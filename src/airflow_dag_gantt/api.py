"""Partie HTTP du plugin Global Dag Gantt : app FastAPI + requêtes SQLAlchemy.

Importé par `plugin.py` (et testable sans plugin : `TestClient(app)`).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from airflow.models import DagModel, DagRun, DagTag
from airflow.utils.session import create_session
from fastapi import FastAPI, HTTPException, Query, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select

from . import BUNDLE_NAME, URL_PREFIX, __version__

#: Bundle embarqué **dans le paquet** (copié par hatch_build.py), plus un fichier
#: qui traîne à côté de `plugins/dag_gantt_plugin.py`.
BUNDLE_PATH = Path(__file__).parent / "static" / BUNDLE_NAME

app = FastAPI(title="Dag Gantt Plugin", version=__version__)


def _utc_day_window(date_str: str | None) -> tuple[datetime, datetime]:
    """Fenêtre [00:00, 24:00) UTC de la journée demandée (défaut : aujourd'hui).

    **Chemin de compatibilité** : `?date=` reste utile en curl et pour les appels existants, mais
    le Gantt ne l'utilise plus. Une journée UTC dessinée sur un axe local fait disparaître les runs
    démarrés entre minuit et le décalage du fuseau (1 h à Paris l'hiver, 2 h l'été) : c'est le bug
    que les bornes `start`/`end` sont venus corriger.
    """
    if date_str:
        try:
            day = datetime.strptime(date_str, "%Y-%m-%d")
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="date must use the YYYY-MM-DD format",
            ) from exc
    else:
        day = datetime.now(UTC)
    day_start = datetime(day.year, day.month, day.day, tzinfo=UTC)
    return day_start, day_start + timedelta(days=1)


def _instant(raw: str, field: str) -> datetime:
    """Un instant ISO-8601 **avec décalage**, ramené en UTC.

    Le décalage est exigé, pas deviné : un naïf `2026-12-09T00:00:00` serait lu comme local par
    certaines bibliothèques et comme UTC par d'autres, ce qui réintroduirait exactement la
    discussion de référentiel que ces bornes closent.
    """
    text = raw.strip()
    # `toISOString()` rend un `Z` final que `datetime.fromisoformat` n'accepte qu'à partir de
    # Python 3.11, alors qu'Airflow 3 tourne encore sur 3.10 sur certaines images : on le traduit.
    if text.endswith("Z"):
        text = f"{text[:-1]}+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{field} must be an ISO-8601 instant, e.g. 2026-12-08T23:00:00+00:00",
        ) from exc
    if parsed.tzinfo is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{field} must carry a UTC offset",
        )
    return parsed.astimezone(UTC)


def _window(
    date_str: str | None, start_str: str | None, end_str: str | None
) -> tuple[datetime, datetime]:
    """Fenêtre `[start, end)` demandée, à la milliseconde près et sans référentiel serveur.

    Le client (le navigateur) connaît la journée **telle qu'il la vit** : il envoie les deux
    instants, le serveur ne raisonne donc plus jamais en « journée » et ne peut plus se tromper de
    fuseau. `date=` (journée UTC) reste accepté quand aucune borne n'est fournie.
    """
    if not (start_str or end_str):
        return _utc_day_window(date_str)
    if not (start_str and end_str):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="start and end must come together",
        )
    start, end = _instant(start_str, "start"), _instant(end_str, "end")
    if end <= start:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="end must be after start"
        )
    return start, end


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _text(value: object | None) -> str | None:
    """`run_type` en chaîne nue : la colonne est un `str`-`Enum` (`DagRunType`).

    Sans ce passage, FastAPI sérialiserait quand même la valeur (l'enum hérite de `str`) mais le
    contrat du payload dépendrait d'un détail d'implémentation d'Airflow.
    """
    return str(value) if value is not None else None


# Endpoint synchrone volontairement : FastAPI l'exécute dans son threadpool,
# ce qui évite de bloquer l'event loop avec les requêtes SQLAlchemy.
@app.get("/api/runs")
def get_runs(
    date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    start: str | None = Query(default=None, max_length=40),
    end: str | None = Query(default=None, max_length=40),
) -> dict[str, Any]:
    """**Tous** les DagRun démarrés dans la fenêtre demandée, avec leurs tags.

    La fenêtre se donne soit en instants explicites (`start` + `end`, ISO-8601 à décalage — c'est
    ce que le Gantt envoie, lui qui sait ce qu'est « la journée du 9 » chez son navigateur), soit
    en journée UTC (`date=YYYY-MM-DD`, conservé pour curl et les appels existants).

    Aucun plafond : la vue est une vue d'ensemble de la fenêtre, un run masqué est une information
    perdue. La densité est absorbée par l'agrégation côté front (`js/src/lib/aggregation.js`), pas
    par une troncature côté base.
    """
    day_start, day_end = _window(date, start, end)
    started_at = func.coalesce(DagRun.start_date, DagRun.run_after)

    with create_session() as session:
        rows = session.execute(
            select(
                DagRun.dag_id,
                DagRun.run_id,
                DagRun.state,
                DagRun.run_type,
                DagRun.start_date,
                DagRun.end_date,
                DagRun.logical_date,
            )
            .join(DagModel, DagModel.dag_id == DagRun.dag_id)
            .where(started_at >= day_start, started_at < day_end)
            .order_by(started_at)
        ).all()

        dag_ids = {row.dag_id for row in rows}
        tags_by_dag: dict[str, list[str]] = {}
        if dag_ids:
            for dag_id, tag_name in session.execute(
                select(DagTag.dag_id, DagTag.name).where(DagTag.dag_id.in_(dag_ids))
            ):
                tags_by_dag.setdefault(dag_id, []).append(tag_name)

    runs = [
        {
            "dag_id": row.dag_id,
            "run_id": row.run_id,
            "state": row.state,
            # Le **mode de déclenchement** (scheduled / manual / asset_triggered…) : c'est ce que
            # l'infobulle résume par ⏰ / ▶️ / 🤖. Le `run_id` porte déjà ce préfixe, mais le deviner
            # serait un contrat implicite — le Gantt ne retombe dessus qu'en filet.
            "run_type": _text(row.run_type),
            "start": _iso(row.start_date) or _iso(row.logical_date),
            "end": _iso(row.end_date),
            "logical_date": _iso(row.logical_date),
            "tags": sorted(tags_by_dag.get(row.dag_id, [])),
        }
        for row in rows
    ]

    return {
        "date": date or day_start.date().isoformat(),
        "window": {"start": _iso(day_start), "end": _iso(day_end)},
        "count": len(runs),
        "runs": runs,
    }


@app.get(f"/{BUNDLE_NAME}")
def serve_react_component():
    if not BUNDLE_PATH.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Bundle not built yet: {BUNDLE_PATH} (run ./build.sh)",
        )
    return FileResponse(
        path=str(BUNDLE_PATH),
        media_type="application/javascript",
        filename=BUNDLE_NAME,
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0",
        },
    )


@app.get("/")
def root():
    return {
        "message": "📊 Dag Gantt Plugin",
        "type": "react_app",
        "component_url": f"{URL_PREFIX}/{BUNDLE_NAME}",
        "api": f"{URL_PREFIX}/api/runs?start=<ISO>&end=<ISO>",
        "api_compat": f"{URL_PREFIX}/api/runs?date=YYYY-MM-DD (journée UTC)",
        "description": "Global Gantt of every DagRun of a day, filterable by name/tag/state",
    }
