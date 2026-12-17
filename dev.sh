#!/usr/bin/env bash
# Boucle de développement du plugin : pousser le code dans le conteneur QUI TOURNE,
# sans reconstruire l'image.
#
#   ./dev.sh js      bundle JS + copie à chaud   (~1 s)  → rafraîchir le navigateur
#   ./dev.sh watch   idem, en continu (webpack --watch + copie à chaque compile)
#   ./dev.sh py      .py dans site-packages + restart api-server (~6 s)
#   ./dev.sh all     js + py
#   ./dev.sh full    ./build.sh + astro dev restart (~20 s) ← LA VÉRITÉ (image rebuildée)
#   ./dev.sh whl     wheel construite ici + installée dans le conteneur qui tourne (~20 s)
#                    ← teste LE PAQUET (entry point, `static/`, version), pas des fichiers
#                    copiés à la main. Jetable aussi : `astro dev restart` remet la wheel de l'image.
#                    --container <nom> : autre conteneur que l'api-server astro (ex. un conteneur
#                    Airflow maison) ; --venv : installe dans ./.venv du dépôt ;
#                    --no-restart : installe sans relancer (pour restart soi-même les 4 procs).
#                    C'est ce qu'on utilise pour tester une version AVANT toute publication (l'image,
#                    elle, ne connait que `COPY dist/`).
#   ./dev.sh url     URL directe de l'api-server (le port change à chaque restart)
#   ./dev.sh api     GET /api/runs en JSON lisible
#   ./dev.sh logs    logs de l'api-server
#   ./dev.sh seed    échantillon de runs de démonstration dans la base du conteneur ciblé
#                    (~6 s, ~100 DAGs, ~480 runs/jour sur 14 jours) — voir tools/seed_gantt_demo.py.
#                    Options passées telles quelles : --days N | --report | --purge.
#
# ⚠️ `js`/`py` écrivent dans le conteneur : c'est **jetable** — `astro dev restart|kill`,
#    un rebuild d'image ou un `docker cp` concurrent écrasent tout ; le paquet installé
#    vient de la wheel. Valider pour de vrai avec `./dev.sh full` avant de committer.
#    Cas vérifié : un `dev.sh js` donné APRÈS le dernier `./build.sh` voit son correctif
#    ressusciter en vieux bundle au restart suivant (l'image ré-installe la wheel d'avant)
#    — après la dernière modif JS, le dernier mot est à `./build.sh`.
#
# Pourquoi ça marche sans restart côté JS : `api.py` sert le bundle par `FileResponse`
# (lecture à chaque requête, `cache-control: no-cache`) — le fichier change, le navigateur
# suit. Côté Python en revanche, Airflow ne charge les plugins qu'au démarrage du
# processus → le restart du conteneur est unavoidable (mais 6 s, pas 2 min).
set -euo pipefail
cd "$(dirname "$0")"

PKG=airflow_dag_gantt
BUNDLE=dag-gantt-widget.js
PROCS=(api-server dag-processor scheduler triggerer)

die() { echo "dev.sh: $*" >&2; exit 1; }

# Le conteneur api-server de CE projet : celui dont le `dags/` monté est celui d'ici.
# (Plusieurs envs astro dev peuvent tourner en parallèle sur le poste — ici un env
# orphelin d'un ancien chemin et un projet voisin.)
api_container() {
  local c src
  for c in $(docker ps --format '{{.Names}}' | grep -- '-api-server-1$'); do
    src=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/usr/local/airflow/dags"}}{{.Source}}{{end}}{{end}}' "$c")
    [ "$src" = "$PWD/dags" ] && { echo "$c"; return 0; }
  done
  return 1
}

# Drapeaux, acceptes n'importe où dans la ligne : `--container <nom>` (sinon l'api-server astro de
# CE projet) et `--venv` (le .venv du dépôt, pour pytest/ty sur le paquet packagé).
CONTAINER=${DEV_CONTAINER:-}
VENV=0
RESTART=1
ARGS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --container) CONTAINER=${2:-}; shift ;;
    --container=*) CONTAINER=${1#*=} ;;
    --venv) VENV=1 ;;
    --no-restart) RESTART=0 ;;
    *) ARGS+=("$1") ;;
  esac
  shift
done
set -- ${ARGS[@]+"${ARGS[@]}"}

CMD=${1:-js}
if [ "$CMD" = "help" ] || [ "$CMD" = "-h" ] || [ "$CMD" = "--help" ]; then
  sed -n "2,35p" "$0"
  exit 0
fi

if [ "$CMD" = whl ] && [ "$VENV" = 1 ]; then
  C=""  # `whl --venv` n'a rien a pousser dans un conteneur
elif [ -n "$CONTAINER" ]; then
  C=$(docker ps --format '{{.Names}}' | grep -m1 -- "$CONTAINER") \
    || die "pas de conteneur courant correspondant à « $CONTAINER » (docker ps)"
else
  C=$(api_container) || die "pas d'api-server astro dev pour $PWD — lancer \`astro dev start\` ou donner \`--container <nom>\`"
fi

site_pkgs() {
  docker exec "$C" python -c "import ${PKG} as p, pathlib; print(pathlib.Path(p.__file__).parent)"
}

SP=""
case "$CMD" in
  # `whl` n'en a pas besoin (et ne doit pas en avoir besoin : installer le paquet dans un conteneur
  # qui ne l'a pas est justement le cas d'usage).
  js | watch | py | all)
    SP=$(site_pkgs) || die "paquet ${PKG} absent de ${C} — \`./dev.sh full\` (ou \`whl\`)"
    ;;
esac

push_bundle() {
  [ -f js/dist/$BUNDLE ] || die "js/dist/$BUNDLE absent — \`cd js && bun run build\`"
  docker cp "js/dist/$BUNDLE" "$C:$SP/static/$BUNDLE"
  echo "  bundle poussé → rafraîchir le navigateur (Ctrl+Shift+R)"
}

build_js() { ( cd js && bun run build >/dev/null ) || die "bun run build a échoué — \`cd js && bun run build\` pour le détail"; }

wait_ready() {
  local i
  for i in $(seq 1 60); do
    docker exec "$C" python -c "
import urllib.request,sys
try: sys.exit(0 if urllib.request.urlopen('http://localhost:8080/dag-gantt-plugin/api/runs', timeout=2).status == 200 else 1)
except Exception: sys.exit(1)" >/dev/null 2>&1 && { echo "  api-server prêt (${i}s)"; return 0; }
    sleep 1
  done
  die "api-server toujours pas prêt après 60 s — \`./dev.sh logs\`"
}

host_url() {
  local p
  p=$(docker inspect -f '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}' "$C")
  echo "http://127.0.0.1:${p}/dag-gantt-plugin"
}

case "$CMD" in
  js)
    time build_js
    push_bundle
    ;;
  watch)
    echo "webpack --watch (log: /tmp/dag-gantt-webpack.log) + copie à chaque compile — Ctrl-C pour stopper"
    ( cd js && bun run dev >/tmp/dag-gantt-webpack.log 2>&1 ) &
    wpid=$!
    trap 'kill "$wpid" 2>/dev/null || true' EXIT
    last=""
    while :; do
      sig=$(stat -c '%Y-%s' "js/dist/$BUNDLE" 2>/dev/null || echo "")
      if [ -n "$sig" ] && [ "$sig" != "$last" ]; then last=$sig; push_bundle; fi
      sleep 1
    done
    ;;
  py)
    for f in "src/$PKG"/*.py; do docker cp "$f" "$C:$SP/$(basename "$f")"; done
    if [ "${2:-}" = "--all" ]; then
      for p in "${PROCS[@]}"; do docker restart "${C%-api-server-1}-$p-1" >/dev/null; done
      echo "  4 processus restart (le plugin se charge aussi dans scheduler/triggerer/dag-processor)"
    else
      docker restart "$C" >/dev/null
    fi
    wait_ready
    ;;
  all)
    time build_js; push_bundle
    "$0" py "${2:-}"
    ;;
  seed)
    # Le script part dans le conteneur et s'y exécute : c'est là qu'il trouve l'Airflow, l'AIRFLOW_HOME
    # et l'URL de base qu'on veut peupler — rien à reconnecter ici.
    [ -f tools/seed_gantt_demo.py ] || die "tools/seed_gantt_demo.py absent"
    docker cp tools/seed_gantt_demo.py "$C:/tmp/seed_gantt_demo.py"
    # `${@:2}` : `$1` est encore « seed », le script ne veut que les options qui suivent.
    docker exec "$C" python /tmp/seed_gantt_demo.py "${@:2}"
    echo "  base peuplée — ./dev.sh seed --purge pour retirer l'échantillon (mêmes drapeaux --container)"
    ;;
  full)
    ./build.sh
    astro dev restart
    ;;
  whl)
    time ./build.sh
    WHEEL=$(ls -1t dist/*.whl 2>/dev/null | head -1)
    [ -n "$WHEEL" ] || die "aucune wheel dans dist/ — ./build.sh a échoué ?"
    if [ "$VENV" = 1 ]; then
      [ -x .venv/bin/python ] || die ".venv absent — lancer \`uv sync\`"
      # --reinstall : la version ne bouge pas entre deux essais du meme commit, sinon pip ne fait rien.
      uv pip install --python .venv/bin/python --no-deps --no-index --reinstall "$WHEEL"
      echo "  $WHEEL → .venv (pytest/ty voient desormais le paquet installe, static/ compris)"
      echo "  ⚠ le paquet n'est plus en editable ici : un \`uv sync\` le remet en editable."
      exit 0
    fi
    # La wheel entre par stdin et non par `docker cp` : cp ecrit en root dans /tmp, et le `rm` final
    # en utilisateur airflow echouerait (« Operation not permitted », constate).
    docker exec -i "$C" sh -c "cat > /tmp/$(basename "$WHEEL")" < "$WHEEL"
    # pip d'abord, uv en repli : les images astro ont pip, d'autres images n'ont que uv.
    # --no-deps : apache-airflow est deja dans l'image, on n'y touche pas.
    # --force-reinstall / --reinstall : sans eux, reinstaller la MEME version est un no-op.
    docker exec "$C" sh -c "
      set -e
      W=/tmp/$(basename "$WHEEL")
      if python -m pip --version >/dev/null 2>&1; then
        python -m pip install --no-deps --no-index --force-reinstall \"\$W\"
      else
        uv pip install --python \"\$(command -v python)\" --no-deps --no-index --reinstall \"\$W\"
      fi
      rm -f \"\$W\"
    "
    if [ "$RESTART" = 1 ]; then
      docker restart "$C" >/dev/null
      wait_ready
      echo "  → $(host_url)"
    else
      echo "  installé sans restart — le plugin n'est recharge qu'au demarrage du processus"
    fi
    ;;
  url)
    host_url
    ;;
  api)
    if command -v jq >/dev/null; then
      curl -s "$(host_url)/api/runs${2:+?date=$2}" | jq .
    else
      curl -s "$(host_url)/api/runs${2:+?date=$2}"
    fi
    ;;
  logs)
    shift; docker logs -f --tail 100 "$C" "$@"
    ;;
  -h|--help|help)
    sed -n "2,35p" "$0"
    ;;
  *)
    die "commande inconnue: $CMD (voir ./dev.sh help)"
    ;;
esac
