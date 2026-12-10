"""Échantillon d'historique pour le Gantt : des runs de démonstration **sans DAG réel**.

Le Gantt se lit sur une journée entière, tous DAGs confondus. Avec les 3 DAGs de `dags/`, un écran
ne montre que 3 lignes et quelques heures : rien qui ressemble à une plateforme, et surtout rien
pour voir ce qui se passe entre minuit et 02:00 (l'heure que le bug UTC avalait) ou après 19:00
(la borne « fin de journée »). Attendre ce profil avec de vrais DAGs signifierait laisser le
scheduler mastiquer des dizaines de milliers de tâches.

Ce script écrit donc l'historique directement dans la metadata base — `dag`, `dag_tag`, `dag_run` —
et rien d'autre. C'est le chemin volontairement **raccourci** :

- ce qui est faux après coup : il n'y a pas de fichier de DAG derrière ces lignes, donc les liens
  du Gantt vers `/dags/<dag_id>` ou `/dags/<dag_id>/runs/<run_id>` tombent sur « DAG introuvable ».
  L'échantillon sert à **regarder** une journée, pas à cliquer jusqu'à la grille d'un run ;
- ce qui est vrai : les colonnes que le plugin lit (`start_date`, `end_date`, `logical_date`,
  `state`, `run_id`, les tags) portent des valeurs réalistes, et c'est tout ce que voit l'API.

Déterminisme : aucun tirage aléatoire — chaque run est haché depuis son `(dag_id, instant)`. Deux
executions avec les mêmes options produisent le même écran (et `bandit` n'aime pas `random()`).

Usage (dans l'environnement Airflow dont la base doit être peuplée) :

    python tools/seed_gantt_demo.py                 # 14 jours, puis aujourd'hui jusqu'à maintenant
    python tools/seed_gantt_demo.py --days 3
    python tools/seed_gantt_demo.py --purge         # ne supprimer que ce que ce script a écrit
    python tools/seed_gantt_demo.py --report

`./dev.sh seed` fait la même chose dans le conteneur qui tourne (`--purge` passe au travers).
"""

from __future__ import annotations

import argparse
import zlib
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from airflow.models import DagTag
from airflow.models.dag import DagModel
from airflow.models.dag_version import DagVersion
from airflow.models.dagbundle import DagBundleModel
from airflow.models.dagrun import DagRun
from airflow.utils.session import create_session
from airflow.utils.types import DagRunType
from sqlalchemy import delete, func, insert, select

#: Mode de déclenchement par défaut : la colonne est un simple VARCHAR(50) et `scheduled` est ce que
#: la base met elle-même. Le Gantt ne le filtre pas, mais le préfixe du `run_id` et les liens
#: natifs, si.
RUN_TYPE = DagRunType.SCHEDULED.value

#: Modes réellement écrits pour les runs de la journée : ~85 % programmés, 10 % à la main, 5 % par
#: asset. L'infobulle du Gantt résume le déclenchement (⏰ / ▶️ / 🤖) : un échantillon 100 %
#: programmé ne montrerait jamais les deux autres icônes, ni le récap « ⏰ programmé ×11 · ▶️ à la
#: main ×1 » d'une barre agrégée qui mélange les deux.
RUN_TYPE_MIX: tuple[tuple[str, int], ...] = (
    (DagRunType.SCHEDULED.value, 850),
    (DagRunType.MANUAL.value, 100),
    (DagRunType.ASSET_TRIGGERED.value, 50),
)

#: Marqueur de tout ce que ce script écrit : les noms de DAGs portent ce préfixe. `--purge` ne
#: touche **que** ces dag_id — la liste vient de FAMILIES, jamais d'un tag.
PREFIX = "gantt_"


@dataclass(frozen=True)
class Family:
    """Une famille de DAGs : son vocabulaire, ses heures de passage, sa durée typique.

    Les heures sont choisies en **heures locales du fuseau de la base** telles quelles (le Gantt
    dessinera en heures locales du navigateur) : `night=(0, 4)` fait expressément tomber des runs
    dans la petite heure après minuit, celle qui disparaissait de la vue.
    """

    name: str
    step: str
    ids: tuple[str, ...]
    cadence: str  # 'daily' | 'hourly' | 'every2h' | 'quarter'
    window: tuple[int, int]  # heures [de, a] de passage pour un passage quotidien
    minutes: tuple[int, int]  # durée [min, max]
    fail_rate: int  # 0..100
    multiples: int = 1  # un même DAG passe n fois par jour (le « x3 » d'une ligne de la vue)


FAMILIES = (
    # Une journée d'échantillon doit ressembler à une journée de plateforme : des collectes tôt
    # levenues, de la normalisation qui s'étale, de l'ingestion la nuit, du spark qui traîne et
    # tombe en grappe, des sondes toutes les 13 minutes. Les `fail_rate` visent ~15 % de rouge sur
    # la journée, pas 2 % : un écran tout vert ne montre rien du filtre d'états.
    Family(
        "collecte",
        "collecte",
        (
            "capteurs",
            "meteo",
            "referentiel",
            "capteurs_indus",
            "iot_gateways",
            "compteurs",
            "qualite_antenne",
            "flux_meteo_france",
            "compteurs_eau",
            "sonde_reseau",
            "bornes_recharge",
            "compteur_gaz",
            "teleinfo",
            "antennes_4g",
        ),
        "daily",
        (5, 9),
        (3, 14),
        7,
        1,
    ),
    Family(
        "collecte_flux",
        "collecte",
        ("logistique", "stock", "rh", "factures", "fournisseurs", "immobilisations"),
        "every2h",
        (6, 22),
        (2, 6),
        5,
        1,
    ),
    Family(
        "dbt",
        "normalisation",
        (
            "freshness_commandes",
            "freshness_ventes",
            "freshness_clients",
            "preparsed_ventes",
            "preparsed_stocks",
            "preparsed_clients",
            "prep_core",
            "prep_ref",
            "prep_qualite",
            "prep_finance",
            "prep_energie",
            "prep_transport",
            "prep_tiers",
            "prep_contrats",
        ),
        "daily",
        (6, 11),
        (4, 18),
        18,
        1,
    ),
    Family(
        "dbt_flux",
        "normalisation",
        ("prep_sante", "prep_industrie"),
        "every2h",
        (7, 19),
        (3, 9),
        10,
        1,
    ),
    Family(
        "ingestion",
        "ingestion",
        (
            "nestor",
            "gescom",
            "sap_ecc",
            "carbone",
            "crm",
            "tickets",
            "nomenclature",
            "sieur",
            "medaille",
            "gpsr",
            "framat",
        ),
        "daily",
        (1, 4),
        (8, 26),
        15,
        1,
    ),
    Family(
        "ingestion_edl",
        "ingestion",
        ("edl_ord", "edl_par_flux", "edl_hist"),
        "daily",
        (0, 3),
        (6, 22),
        12,
        2,
    ),
    Family(
        "spark",
        "spark",
        (
            "meteo",
            "orders",
            "customers",
            "stocks",
            "billing",
            "quality",
            "ml_features",
            "agreg_daily",
            "agreg_hourly",
            "dedup_events",
        ),
        "daily",
        (8, 14),
        (18, 58),
        40,
        3,
    ),
    Family(
        "spark_stream",
        "spark",
        ("stream_health", "reconcil_s3"),
        "hourly",
        (0, 23),
        (2, 7),
        6,
        1,
    ),
    Family(
        "edl",
        "edl",
        tuple(f"par_{n:03d}" for n in range(1, 17)),
        "daily",
        (0, 4),
        (5, 34),
        22,
        2,
    ),
    Family(
        "edl",
        "edl",
        tuple(f"par_{n:03d}" for n in range(17, 25)),
        "daily",
        (20, 23),
        (4, 20),
        20,
        1,
    ),
    Family(
        "enrich",
        "enrich",
        (
            "customerrequest",
            "customer_master",
            "status_history",
            "service_new",
            "pricing_catalog",
            "addresses",
            "habilitation",
            "referentiel_humain",
            "geo_localisation",
            "catalogue_produit",
        ),
        "daily",
        (14, 20),
        (7, 28),
        16,
        1,
    ),
    Family(
        "monitoring_sonde",
        "monitoring",
        ("freshness_alert", "quota_check"),
        "hourly",
        (0, 23),
        (1, 4),
        3,
        1,
    ),
    # Le « 48x » d'une ligne de la vue : une sonde toutes les ~13 min, deux lignes comme ça.
    Family(
        "monitoring_metric",
        "monitoring",
        ("s3_metric", "latence_bronze"),
        "quarter",
        (0, 23),
        (1, 3),
        3,
        3,
    ),
)


def _rand(*keys: object) -> int:
    """Entier 0..999 déterministe — `crc32` suffit et ne déclenche pas `bandit` sur `random`."""
    return zlib.crc32("|".join(str(k) for k in keys).encode()) % 1000


def _run_type(dag_id: str, stamp: datetime) -> str:
    """Mode de déclenchement d'un run, **déterministe** comme tout le reste du script.

    Le `run_id` doit porter le même préfixe (`Airflow` construit `<run_type>__<suffixe>` et son
    `DagRunType.from_run_id()` le relit) : tirer l'un sans l'autre écrirait des runs incohérents.
    """
    roll = _rand(dag_id, stamp.isoformat(), "run_type")
    for run_type, weight in RUN_TYPE_MIX:
        if roll < weight:
            return run_type
        roll -= weight
    return RUN_TYPE_MIX[0][0]


#: dag_id -> famille, construit une fois. Une recherche par préfixe ne distingue pas deux familles
#: qui partagent un segment d'identité (la collecte quotidienne et la collecte toutes les 2 h) ;
#: une table, elle, ne devine rien — et une confusion silencieuse coûtait la moitié des runs.
_BY_ID: dict[str, Family] = {
    f"{PREFIX}{family.name}_{suffix}": family for family in FAMILIES for suffix in family.ids
}


def dag_ids() -> list[str]:
    """Tous les dag_id de l'échantillon — la liste que `--purge` supprime, et rien d'autre."""
    return list(_BY_ID)


def _steps_of(dag_id: str) -> list[str]:
    """Tags d'un DAG d'échantillon : l'étape du pipeline, une seule.

    Pas de marque « démo » commune aux 100 DAGs : le groupement par défaut retient le tag le plus
    fréquent de la fenêtre, donc une marque partagée par tout l'échantillon écrasait les étapes et
    fondait la vue en un seul groupe. L'étape reste le tag, le préfixe `gantt_` suffit à reconnaître
    ce qui vient d'ici.
    """
    return [_BY_ID[dag_id].step]


def _family_of(dag_id: str) -> Family:
    return _BY_ID[dag_id]


def _runs_of_day(dag_id: str, day: datetime, now: datetime) -> list[dict]:
    """Les runs d'un DAG pour une journée locale donnée, à l'exclusion de l'avenir.

    Un passage quotidien garde la même heure à quelques minutes près d'un jour à l'autre (un batch
    ne se réveille pas à une heure différente chaque matin) : l'heure vient d'un hash de
    `(dag_id, jour de la semaine)`, pas de `(dag_id, date)` — d'où le `weekday()`.
    """
    family = _family_of(dag_id)
    seed = _rand(dag_id, day.date().weekday())
    out: list[dict] = []

    if family.cadence == "daily":
        lo, hi = family.window
        span = max(hi - lo, 0)
        hour = lo + (seed % (span + 1))
        minute = (seed // 97) % 60
        starts = [day.replace(hour=hour, minute=minute, second=(seed // 7) % 60)]
        starts += [
            s + timedelta(hours=6 * (i + 1)) for s in starts for i in range(family.multiples - 1)
        ]
    elif family.cadence == "every2h":
        lo, hi = family.window
        starts = [
            day.replace(hour=h, minute=(seed + h * 13) % 60, second=0) for h in range(lo, hi + 1, 2)
        ]
    elif family.cadence == "hourly":
        starts = [day.replace(hour=h, minute=(seed + h * 17) % 60, second=0) for h in range(24)]
    else:  # 'quarter' : un quota toutes les ~13 min, le « 48x » d'une ligne de la vue
        starts = [day.replace(minute=0) + timedelta(minutes=13 * i + seed % 11) for i in range(96)]

    for stamp in starts:
        if stamp > now:
            continue
        roll = _rand(dag_id, stamp.isoformat())
        failed = roll < family.fail_rate * 10
        # Une heure « pourrie » par jour fait tomber toute la famille spark ensemble : c'est ce qui
        # donne une grappe d'échecs (cent barres rouges alignées) plutôt qu'un bruit éparpillé.
        if family.step == "spark" and _rand("badhour", day.date(), stamp.hour) < 120:
            failed = True
        lo, hi = family.minutes
        minutes = lo + (_rand(dag_id, stamp.isoformat(), "dur") % max(hi - lo, 1))
        end = stamp + timedelta(minutes=minutes, seconds=roll % 60)
        state = "failed" if failed else "success"
        if end > now:  # la journée en cours : ce qui n'a pas encore eu le temps de finir
            state, end = "running", None
        run_type = _run_type(dag_id, stamp)
        out.append(
            {
                "dag_id": dag_id,
                "run_id": f"{run_type}__{stamp.strftime('%Y-%m-%dT%H:%M:%S+00:00')}",
                "run_type": run_type,
                "logical_date": stamp,
                "run_after": stamp,
                "start_date": stamp,
                "end_date": end,
                "state": state,
            }
        )
    return out


def _plan(days: int, now: datetime) -> list[dict]:
    ids = dag_ids()
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    rows: list[dict] = []
    for offset in range(days, -1, -1):
        day = midnight - timedelta(days=offset)
        for dag_id in ids:
            rows.extend(_runs_of_day(dag_id, day, now))
    return rows + _live_tail(ids, now)


def _live_tail(ids: list[str], now: datetime) -> list[dict]:
    """Des runs **en cours** et **en file** à l'instant où l'on seed.

    Un run n'est « running » que si sa durée le fait déborder sur `now`, ce qui n'arrive qu'une fois
    par jour par DAG : sans ce rattrapage, la ligne « maintenant » ne croiserait aucune barre
    étirée, et le `start_date` null des runs en file ne serait jamais dessiné — deux chemins du
    plugin qu'un échantillon est justement là pour montrer.
    """
    tail: list[dict] = []
    for index, dag_id in enumerate(ids):
        roll = _rand("live", dag_id)
        if roll < 90:  # ~9 % des DAGs ont un run qui tourne au moment du seed
            started = now - timedelta(minutes=roll * 6 % 55, seconds=roll % 60)
            tail.append(
                {
                    "dag_id": dag_id,
                    "run_id": f"scheduled__{started.strftime('%Y-%m-%dT%H:%M:%S+00:00')}",
                    "run_type": RUN_TYPE,
                    "logical_date": started,
                    "run_after": started,
                    "start_date": started,
                    "end_date": None,
                    "state": "running",
                }
            )
        elif roll > 985:  # et quelques-uns attendent un worker : pas de start_date du tout
            queued = now - timedelta(minutes=index % 9)
            tail.append(
                {
                    "dag_id": dag_id,
                    "run_id": f"scheduled__{queued.strftime('%Y-%m-%dT%H:%M:%S+00:00')}",
                    "run_type": RUN_TYPE,
                    "logical_date": queued,
                    "run_after": queued,
                    "start_date": None,
                    "end_date": None,
                    "state": "queued",
                }
            )
    return tail


def seed(days: int, now: datetime, batch: int = 400) -> int:
    ids = dag_ids()
    with create_session() as session:
        bundle = session.execute(select(DagBundleModel.name)).scalars().first()
        if not bundle:
            raise SystemExit("aucun dag_bundle en base : lancer `airflow db migrate` d'abord")

        # Une version par DAG, réduite à son minimum : `owners`, `dag_display_name` et les
        # `timetable_*` sont des hybrides calculés depuis cette version en Airflow 3 — les passer au
        # constructeur lève un `AttributeError`.
        known = set(
            session.execute(select(DagModel.dag_id).where(DagModel.dag_id.in_(ids))).scalars()
        )
        for dag_id in ids:
            if dag_id in known:
                continue
            session.add(
                DagModel(
                    dag_id=dag_id,
                    bundle_name=bundle,
                    bundle_version=1,
                    fileloc=f"/seeded/{dag_id}.py",
                )
            )
        session.flush()

        # Les tags alimentent le groupement par tag principal du Gantt : sans `dag_tag`, toutes les
        # lignes tomberaient dans « autre » et l'onglet Affichage n'aurait rien à prioriser.
        tagged = set(session.execute(select(DagTag.dag_id).where(DagTag.dag_id.in_(ids))).scalars())
        for dag_id in ids:
            if dag_id not in tagged:
                session.add_all(DagTag(dag_id=dag_id, name=name) for name in _steps_of(dag_id))
        session.flush()

        for dag_id in ids:
            if session.execute(
                select(func.count()).select_from(DagVersion).where(DagVersion.dag_id == dag_id)
            ).scalar():
                continue
            session.add(
                DagVersion(
                    dag_id=dag_id,
                    bundle_name=bundle,
                    bundle_version=1,
                    version_number=1,
                    version_data={},
                )
            )
        session.flush()

        rows = _plan(days, now)
        # Reseed = on repart de zéro sur ces dag_id uniquement : sinon les `run_id` déjà écrits
        # feraient un conflit d'unicité sur la moitié du plan.
        session.execute(delete(DagRun).where(DagRun.dag_id.in_(ids)))
        session.flush()

        # Insertion **Core**, pas ORM. En Airflow 3, `DagRun.end_date` est un hybride calculé : le
        # constructeur refuse `end_date=...` alors que la colonne existe — et c'est ce que le Gantt
        # lit pour dimensionner une barre. Le Core écrit la colonne, et 7 000 lignes partent en
        # requêtes préparées par lot au lieu d'autant de `INSERT`.
        insert_run = insert(DagRun.__table__)
        for index in range(0, len(rows), batch):
            session.execute(insert_run, rows[index : index + batch])
        session.commit()
        return len(rows)


def purge() -> int:
    ids = dag_ids()
    with create_session() as session:
        # Compté **avant** de supprimer : `session.execute(delete(...))` est typé `Result` côté
        # SQLAlchemy, et `.rowcount` n'existe que sur `CursorResult` — le compter par un `SELECT`
        # évite un `cast` et garde la requête telle quelle.
        runs = session.execute(
            select(func.count()).select_from(DagRun).where(DagRun.dag_id.in_(ids))
        ).scalar_one()
        session.execute(delete(DagRun).where(DagRun.dag_id.in_(ids)))
        session.execute(delete(DagVersion).where(DagVersion.dag_id.in_(ids)))
        session.execute(delete(DagTag).where(DagTag.dag_id.in_(ids)))
        session.execute(delete(DagModel).where(DagModel.dag_id.in_(ids)))
        session.commit()
        return runs


def report(now: datetime) -> None:
    ids = dag_ids()
    with create_session() as session:
        rows = session.execute(
            select(
                func.date(DagRun.logical_date),
                func.count(),
                func.count().filter(DagRun.state == "failed"),
                func.count().filter(DagRun.state == "running"),
                func.count().filter(DagRun.run_type == DagRunType.MANUAL.value),
                func.count().filter(DagRun.run_type == DagRunType.ASSET_TRIGGERED.value),
                func.min(DagRun.start_date),
                func.max(DagRun.start_date),
            )
            .where(DagRun.dag_id.in_(ids))
            .group_by(func.date(DagRun.logical_date))
            .order_by(func.date(DagRun.logical_date))
        ).all()
        dags = session.execute(
            select(func.count()).select_from(DagModel).where(DagModel.dag_id.in_(ids))
        ).scalar()
    print(f"{dags} DAGs d'échantillon, {len(rows)} journées :")
    for day, total, failed, running, manual, asset, first, last in rows:
        # Les deux dernières colonnes sont ce que l'infobulle affiche comme récap du déclenchement
        # (▶️ / 🤖) : sans elles, un seed 100 % programmé passerait inapercu.
        print(
            f"  {day}  {total:>5} runs  {failed:>4} failed  {running:>3} running"
            f"  {manual:>4} manual  {asset:>4} asset"
            f"  [{first:%H:%M} → {last:%H:%M}]"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--days", type=int, default=14, help="jours d'historique en plus d'aujourd'hui"
    )
    parser.add_argument(
        "--purge", action="store_true", help="supprimer l'échantillon et s'arrêter là"
    )
    parser.add_argument(
        "--report", action="store_true", help="compter ce qui est en base et s'arrêter là"
    )
    args = parser.parse_args()

    now = datetime.now(UTC)
    if args.purge:
        print(f"supprimés : {purge()} runs d'échantillon")
        return
    if args.report:
        report(now)
        return
    count = seed(args.days, now)
    print(f"écrits : {count} runs sur {len(dag_ids())} DAGs ({args.days} jours + aujourd'hui)")
    report(now)


if __name__ == "__main__":
    main()
