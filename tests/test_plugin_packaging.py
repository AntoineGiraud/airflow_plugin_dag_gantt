"""Tests de packaging du paquet `airflow-dag-gantt`.

Conventions d'exécution :

* installer la **wheel** est le chemin qui prouve le plus de choses (c'est ce que consomme le
  déploiement) : `./build.sh && uv venv /tmp/v && uv pip install -p /tmp/v dist/*.whl pytest httpx
  && /tmp/v/bin/pytest -q tests`
* un editable (`uv sync`) **réussit** désormais sans `DAG_GANTT_JS_DIR` : sans bundle fourni
  (`js/dist/` absent), le hook de build y pose un **stub** (voir `hatch_build.py`). Les tests
  qui dépendent du bundle vrai se **skipent** alors, et c'est le job CI « Build + tests » — qui
  installe la **wheel** — qui prouve l'embarquement réel dans l'artefact construit. Si
  `js/dist/` existe déjà (après un `bun run build` local), le hook le câble : le stub n'est que
  le dernier recours, pas le comportement de l'editable.

    # ou, sans venv local, dans l'image Astro du projet (tag `<projet>_<hash>/airflow:latest`,
    # voir `docker images`) ; `astro dev` monte `tests/` mais pas `js/` → 2 tests skipés :
    docker run --rm --entrypoint bash -v "$PWD":/work dag-gantt_f2938e/airflow:latest \\
        -c 'pip install --no-cache-dir /work/dist/*.whl pytest && cd /work && pytest -q tests'
"""

from __future__ import annotations

import re
import sys
import tomllib
from importlib.metadata import PackageNotFoundError, entry_points, version
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
JS_SRC_DIR = REPO_ROOT / "js" / "src"
API_SOURCE = REPO_ROOT / "src" / "airflow_dag_gantt" / "api.py"
PYPROJECT = REPO_ROOT / "pyproject.toml"

# Marqueur écrit par le stub de `hatch_build.py` (installable éditable sans bundle).
STUB_MARKER = "stub posé par hatch_build.py"

EXPECTED_NAME = "dag_gantt"
EXPECTED_URL_PREFIX = "/dag-gantt-plugin"
EXPECTED_BUNDLE_URL = "/dag-gantt-plugin/dag-gantt-widget.js"
EXPECTED_REACT_NAME = "Dag Gantt"


def test_discovery_via_airflow_plugins_entry_point():
    """Le plugin est trouvé par l'entry point, sans fichier dans $PLUGINS_FOLDER."""
    try:
        from airflow.plugins_manager import AirflowPlugin
    except ImportError:  # pragma: no cover - Airflow absent de l'environnement
        pytest.skip("apache-airflow not installed")

    eps = entry_points()
    selected = (
        eps.select(group="airflow.plugins")
        if hasattr(eps, "select")
        else list(eps.get("airflow.plugins", []))
    )
    by_name = {ep.name: ep for ep in selected}
    assert EXPECTED_NAME in by_name, f"{EXPECTED_NAME} not in {sorted(by_name)}"

    loaded = by_name[EXPECTED_NAME].load()
    assert isinstance(loaded, type) and issubclass(loaded, AirflowPlugin)
    assert loaded.__module__ == "airflow_dag_gantt.plugin"


def test_plugin_registration_metadata():
    """Nom, url_prefix et bundle_url cohérents (le nom de `react_apps` est contractuel)."""
    from airflow_dag_gantt.plugin import DagGanttPlugin

    assert DagGanttPlugin.name == EXPECTED_NAME
    (fastapi_app,) = DagGanttPlugin.fastapi_apps
    assert fastapi_app["url_prefix"] == EXPECTED_URL_PREFIX
    (react_app,) = DagGanttPlugin.react_apps
    # ⚠️ cette clé doit être EXACTEMENT le nom posé sur globalThis par le bundle.
    assert react_app["name"] == EXPECTED_REACT_NAME
    assert react_app["bundle_url"] == EXPECTED_BUNDLE_URL
    assert react_app["bundle_url"] == fastapi_app["url_prefix"] + "/dag-gantt-widget.js"


def test_bundle_is_shipped_inside_the_package():
    """Le bundle vit dans le paquet (`static/`), pas à côté d'un fichier de `plugins/`."""
    import airflow_dag_gantt

    bundle = Path(airflow_dag_gantt.__file__).parent / "static" / "dag-gantt-widget.js"
    assert bundle.is_file(), f"missing {bundle} (build the wheel with ./build.sh)"
    content = bundle.read_text(encoding="utf-8")
    if STUB_MARKER in content:
        # Installable éditable sans bundle : le job CI (wheel installée) prouve l'embarquement réel.
        pytest.skip("static/ tient un stub (uv sync sans bundle), pas le bundle vrai")
    assert len(content) > 1024, "suspiciously small bundle"
    assert "globalThis" in content, "bundle must register itself on globalThis"


@pytest.mark.skipif(not JS_SRC_DIR.is_dir(), reason=f"JS sources not available: {JS_SRC_DIR}")
def test_url_contract_between_python_and_js():
    """`API_URL` du bundle == route montée par le plugin (aucune URL en dur qui dérive).

    On balaie toute l'arborescence `js/src` plutôt qu'un fichier nommé : le composant est
    découpé en modules, et ce qui compte est le **contrat** (une seule définition, qui tombe
    sur la route montée), pas l'endroit où il est écrit.
    """
    from airflow_dag_gantt import BUNDLE_NAME, PLUGIN_NAME, URL_PREFIX
    from airflow_dag_gantt.api import BUNDLE_PATH, app

    found = [
        (p, m.group(1))
        for p in sorted(JS_SRC_DIR.rglob("*.js*"))
        for m in [re.search(r"const API_URL\s*=\s*'([^']+)'", p.read_text(encoding="utf-8"))]
        if m
    ]
    assert len(found) == 1, f"API_URL défini {len(found)} fois dans js/src : {found}"
    where, url = found[0]
    assert url == f"{URL_PREFIX}/api/runs", f"{where} : {url}"

    routes = {getattr(r, "path", None) for r in app.routes}
    assert "/api/runs" in routes
    assert f"/{BUNDLE_NAME}" in routes
    assert BUNDLE_PATH.name == BUNDLE_NAME
    assert PLUGIN_NAME not in {"advent_calendar_plugin"}  # garde-fou anti-doublon de nom

    index_js = (REPO_ROOT / "js" / "src" / "index.js").read_text(encoding="utf-8")
    assert re.search(r"globalThis\['Dag Gantt'\]", index_js), (
        "globalThis key must match react_apps[0]['name']"
    )


def test_api_runs_contract():
    """`GET /api/runs` renvoie le contrat attendu ; `date` mal formé → 422 (pattern Query)."""
    pytest.importorskip("fastapi.testclient", reason="httpx required for TestClient")
    from airflow.utils.session import create_session
    from fastapi.testclient import TestClient

    from airflow_dag_gantt.api import app

    # Un `create_session()` qui passe ne prouve rien : sur SQLite il crée juste un
    # fichier vide. On sonde la vraie table lue par l'endpoint.
    try:
        from airflow.models import DagRun
        from sqlalchemy import func, select

        with create_session() as session:
            session.execute(select(func.count()).select_from(DagRun))
    except Exception as exc:  # pragma: no cover - environnement sans métadatabase initialisée
        pytest.skip(f"no initialised Airflow metadata DB: {type(exc).__name__}: {exc}")

    client = TestClient(app)

    ok = client.get("/api/runs", params={"date": "2026-11-09"})
    assert ok.status_code == 200, ok.text
    payload = ok.json()
    assert set(payload) == {"date", "window", "count", "runs"}
    assert payload["date"] == "2026-11-09"
    assert isinstance(payload["runs"], list)

    # Contrat d'**un run** : le Gantt dessine, filtre et résume à partir de ces seules clés. La
    # liste peut être vide (métadatabase neuve) — ce qu'on vérifie ici est la forme, pas le contenu.
    for run in payload["runs"]:
        assert {
            "dag_id",
            "run_id",
            "state",
            "run_type",
            "start",
            "end",
            "logical_date",
            "tags",
        } <= set(run), f"clés manquantes sur un run : {sorted(run)}"
        # `run_type` est un `str`-Enum côté Airflow : l'infobulle en fait une Map lookup, il lui
        # faut une chaîne nue (`scheduled`, `manual`, `asset_triggered`…), pas une repr d'enum.
        assert run["run_type"] is None or isinstance(run["run_type"], str)

    bad = client.get("/api/runs", params={"date": "11/09/2026"})
    assert bad.status_code == 422


def test_api_has_no_daily_run_limit():
    """La vue est une vue d'ensemble de la journée : `/api/runs` ne tronque plus rien.

    Vérifié au niveau du source (même style que `test_url_contract_between_python_and_js`) :
    aucun `.limit(` dans la requête, plus de `RUN_LIMIT`, plus de clé `truncated` dans le
    payload. Un run masqué serait une information perdue ; la densité est absorbée par
    l'agrégation côté front (`js/src/lib/aggregation.js`).
    """
    source = API_SOURCE.read_text(encoding="utf-8")
    assert ".limit(" not in source, "/api/runs ne doit plus plafonner la journée"
    assert "RUN_LIMIT" not in source
    assert '"truncated"' not in source
    # côté front : balayé dans tout `js/src`, la vue étant découpée en modules
    front = "\n".join(p.read_text(encoding="utf-8") for p in JS_SRC_DIR.rglob("*.js*"))
    assert '"truncated"' not in front


def test_no_stale_gantt_file_in_plugins_folder():
    """Un `plugins/*gantt*.py` résiduel **éclipse** le paquet (premier nom gagné)."""
    plugins = REPO_ROOT / "plugins"
    if not plugins.is_dir():
        pytest.skip(f"not running from the plugin repository: {plugins} missing")
    stale = [p for p in plugins.glob("*.py") if "gantt" in p.name.lower()]
    assert not stale, f"remove {stale}: the plugin is distributed as a package now"


@pytest.mark.skipif(
    not (REPO_ROOT / "src" / "airflow_dag_gantt" / "__init__.py").is_file(),
    reason="running against an installed package, sources not available",
)
def test_package_root_imports_no_airflow():
    """`airflow_dag_gantt/__init__.py` n'importe pas airflow → build/diagnostic possibles."""
    source = (REPO_ROOT / "src" / "airflow_dag_gantt" / "__init__.py").read_text("utf-8")
    assert "from airflow" not in source and "import airflow" not in source
    assert sys.version_info >= (3, 12), "plancher du paquet : requires-python >=3.12"


def test_pyproject_declares_no_static_version():
    """`[project]` ne porte **pas** de `version` : elle vient du tag git (hatch-vcs).

    Un retour du champ statique casse tout le build (`Metadata field 'version' cannot be both
    statically defined and listed in project.dynamic`) : `uv lock`, `uv build`, le job CI.
    Le test doit donc parler **avant** la CI, en français.
    """
    project = tomllib.loads(PYPROJECT.read_text("utf-8"))["project"]
    assert "version" not in project, (
        "retirer `version` de `[project]` : la version vient du tag ([tool.hatch.version])"
    )
    assert "version" in project.get("dynamic", []), "`dynamic` doit déclarer `version`"


def test_version_matches_the_installed_distribution():
    """`__version__` == la version de la distribution installée.

    `__version__` se lit dans les métadonnées (`importlib.metadata`) : le test n'a de sens que
    comme garde-fou contre un retour d'une constante écrite à la main, qui divergerait du tag
    dès la release suivante (le log de `on_load` et le wheel raconteraient deux histoires).

    Le nom est lu dans le pyproject plutôt qu'écrit ici : `__init__.py` en porte un littéral
    séparé, et une divergence d'un seul côté donnerait `0.0.0+unknown` **sans erreur**.
    """
    import airflow_dag_gantt

    published_name = tomllib.loads(PYPROJECT.read_text("utf-8"))["project"]["name"]
    try:
        installed = version(published_name)
    except PackageNotFoundError:
        pytest.skip(f"paquet `{published_name}` non installé : rien à comparer à __version__")
    assert airflow_dag_gantt.__version__ == installed


# ---------------------------------------------------------------------------
# Fenêtre de la journée : le référentiel vient du client, plus du serveur
# ---------------------------------------------------------------------------


def test_window_uses_client_instants_and_not_a_utc_day():
    """Une journée « à la française » est deux instants, pas un `[00:00, 24:00)` UTC.

    Le cas qui faisait disparaître des runs : la page du 9 demandée depuis Paris (UTC+1 en
    décembre) court de `2026-12-08T23:00Z` à `2026-12-09T23:00Z`. Un run démarré à 23:30 UTC la
    veille — 00:30 chez celui qui regarde — est de cette page, alors que la journée UTC du 9
    l'excluait.
    """
    from datetime import UTC, datetime

    from airflow_dag_gantt.api import _window

    start, end = _window(None, "2026-12-08T23:00:00Z", "2026-12-09T23:00:00Z")
    assert start == datetime(2026, 12, 8, 23, tzinfo=UTC), "le Z de toISOString() doit être accepté"
    assert end == datetime(2026, 12, 9, 23, tzinfo=UTC)

    night_run = datetime(2026, 12, 8, 23, 30, tzinfo=UTC)  # 00:30 heure de Paris, le 9
    assert start <= night_run < end, "le run du petit matin est bien de la journée demandée"

    legacy_start, legacy_end = _window("2026-12-09", None, None)
    assert not legacy_start <= night_run < legacy_end, (
        "la journée UTC (chemin `date=`) exclut toujours ce run : c'est ce que le client évite "
        "désormais en envoyant ses propres bornes"
    )


def test_window_refuses_ambiguous_bounds():
    """Ni fusion des deux chemins, ni instant sans décalage, ni fenêtre à l'envers."""
    import pytest as _pytest
    from fastapi import HTTPException

    from airflow_dag_gantt.api import _window

    cases = {
        "start and end must come together": (None, "2026-12-08T23:00:00Z", None),
        "start must carry a UTC offset": (None, "2026-12-08T23:00:00", "2026-12-09T23:00:00Z"),
        "end must be after start": (None, "2026-12-09T23:00:00Z", "2026-12-08T23:00:00Z"),
        "start must be an ISO-8601 instant, e.g. 2026-12-08T23:00:00+00:00": (
            None,
            "avant-hier",
            "2026-12-09T23:00:00Z",
        ),
    }
    for detail, args in cases.items():
        with _pytest.raises(HTTPException) as caught:
            _window(*args)
        assert caught.value.status_code == 400, args
        assert caught.value.detail == detail, f"détail attendu « {detail} »"
