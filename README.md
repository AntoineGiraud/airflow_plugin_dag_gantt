# 📊 Global Dag Gantt — plugin Airflow 3

Un plugin **Airflow 3** qui affiche **tous les runs de la journée, tous DAGs confondus**, sur une
seule ligne de temps. Le Gantt natif d'Airflow est confiné à un seul DAG : impossible de voir d'un
coup d'œil ce qui s'est vraiment passé sur la plateforme — enchaînements, chevauchements, goulots.
Il se distribue comme un **vrai paquet pip**, découvert automatiquement par Airflow — aucun fichier
à déposer dans `plugins/`.

![Global Dag Gantt](./docs/dag_gantt.png)

La ligne de temps **zoome automatiquement sur les runs filtrés** (minimum 3 h, graduations
adaptatives, journée complète à la demande) ; la légende fait aussi office de **filtre multi-états**
et l'état de la vue — date, recherche, tag, états, tri, zoom, groupement, **granularité
d'agrégation**, **heure de fin de journée** — voyage dans l'**URL** : un simple copier-coller partage
exactement la même image de la plateforme.

- **Une journée = deux instants, pas « minuit → minuit en UTC »** : la page du jour J couvre
  `[J-1 à H, J à H)` en **heure locale de celui qui regarde**, `H` étant réglable (minuit par défaut,
  `19:00` pour une prod de journée : la veille au soir reste avec la journée de travail). Le serveur
  ne raisonne plus jamais en « jours », il reçoit des bornes — explication complète en §2.4 ;
- **Une ligne `00h UTC` traverse le graphique** : la frontière du jour universel, celle contre
  laquelle on compare les heures `run_after` d'Airflow, reste trouvable à l'œil quelle que soit la
  borne choisie ;
- **Six traits verticaux traversent le corps du graphique** : les heures rondes locales (0, 4, 8, 12,
  16, 20 h), en pointillé, du bandeau d'échelle jusqu'à la dernière ligne — une barre de 20 minutes ne
  se date plus à l'estime. Eux seuls : descendre aussi les graduations de l'axe a été essayé et le
  verdict est net (« trop de traits ») — une journée calendaire en ajoute une douzaine, et le repère
  des 4 h disparaissait dans le bruit. `border.emphasized` (token du thème, §2.3) sous un calque
  `pointer-events: none` : la grille ne dérobe ni clic ni survol ;
- **Une ligne par DAG**, une barre par **tranche de temps**, positionnée et dimensionnée en temps
  réel ; la **ligne entière se surligne** au survol (`bg.emphasized`) — dans une vue à 100 DAGs,
  retrouver les barres de l'un d'eux ne demande plus de suivre la ligne de l'œil. C'est un `:hover`
  CSS, **pas** un état React : piloté par React, chaque changement de ligne re-rendrait les ~1 100
  barres de la page ;
- **Runs agrégés par tranche** (auto selon la fenêtre, ou 1 min / 5 min / 15 min / 30 min / 1 h, ou
  `off`) : les runs d'un même DAG démarrés dans la même tranche deviennent **une seule barre**
  `N×`, **rouge dès qu'un run a échoué**, et l'infobulle explique la fusion (nombre de runs,
  répartition par état). Une journée à 1 000+ runs passe de ~1 300 barres et tooltips à
  quelques centaines de barres et **un** tooltip — `?bin=off` rouvre la vue détaillée ;
- **Infobulle en quatre lignes** : le **nom du DAG en gras**, le mode de déclenchement (⏰ programmé ·
  ▶️ à la main · 🤖 asset · ⏳ backfill, avec les compteurs quand un bucket en mélange), l'heure de
  départ **avec la date**, et la durée **tronquée** à la minute inférieure — `⏱️ 41 min` pour 41 min
  41 s, et jamais `60 min` pour 59 min 59 s : une durée ne s'annonce pas plus longue qu'elle n'est.
  Plus de `run_id` ni de liste des runs du bucket : ce qui s'y trouvait se lit sur la page native que
  la barre ouvre déjà ;
- **Journée complète, sans plafond API** : `/api/runs` renvoie **tous** les runs du jour, la densité
  est absorbée par l'agrégation, pas par une troncature ;
- **DAGs groupés par tag principal** (détection auto du tag le plus fréquent, ou liste d'étapes
  priorisées façon `collecte, normalisation, export`) — en-têtes repliables, lignes compactes ;
  `?group=0` revient à la liste plate ;
- **Couleurs et thème 100 % natifs** : le widget consomme le design system d'Airflow, branding
  d'instance inclus (mécanisme expliqué en §2.3) ;
- **Filtres instantanés** (nom de DAG/run, tag, état) sans rappel serveur ;
- **Les étiquettes de tag sont cliquables** : un clic filtre la vue sur ce tag — ça passe dans l'URL
  (`?tag=`), donc dans le lien qu'on colle ; `Ctrl` (ou `Maj`/`Alt`)+clic ouvre la liste **native**
  des DAGs portant ce tag dans un autre onglet. Le badge reste un vrai `<a href="/dags?tags=…">` : le
  clic du milieu et « ouvrir dans un nouvel onglet » du navigateur fonctionnent aussi ;
- **Un ruban de contrôles à deux onglets** (🔍 Filtres / ⚙️ Affichage), à la Word/Excel : la ligne du
  haut ne garde que la date, les onglets, une puce d'état `🔍 9 h` / `🕐 24 h` (cliquable : elle
  bascule zoom auto ↔ journée complète) et le compteur de runs ; les **puces de filtres** collées aux
  onglets rappellent ce qui filtre et se retirent d'un ✕ — le panneau se replie donc sans jamais
  perdre la trace des filtres ; un `✕ Réinitialiser les filtres` remet la vue à zéro (date conservée) ;
- **Runs en cours** : la barre s'étire jusqu'à l'instant T, vue rafraîchie toutes les 30 s ;
- **Vue d'ensemble, pas un lanceur** : seuls le **nom du DAG** (page du DAG), les **étiquettes de
  tag** (liste native filtrée) et les barres qui servent à quelque chose sont cliquables — un **run
  unique** ouvre sa grille, un **bucket** (ou une barre en échec) ouvre la liste des runs du DAG
  **filtrée sur la journée affichée**, sans filtre d'état. Tout le reste se lit sur place, au survol.

**En pratique :** menu **Parcourir → Dag Gantt**, choix de la date. C'est tout. L'heure de fin de
journée se règle dans l'onglet ⚙️ Affichage (`Fin de journée`) et passe dans l'URL, donc dans les
liens qu'on colle et les pages qu'on met en favori (§2.4).

---

## 1. De quoi on parle

**Airflow** est un ordonnanceur de workflows écrits en Python : on décrit des **DAGs** (graphes de
tâches), il planifie, exécute, réessaie, surveille. Cinq composants à connaître : le **scheduler**
(déclenche), les **dag-processors** (lisent les fichiers de DAGs), les **workers** (exécutent), la
**metadata database** (toute l'histoire des exécutions — c'est elle que lit ce plugin) et l'**API +
UI web** (React, Chakra UI). Un **plugin** s'y branche sans le forker : une API FastAPI d'un côté,
une page React ajoutée à la navigation de l'autre (§2.1).

**Astro CLI** (Astronomer) encapsule un projet Airflow local dans Docker Compose : un dossier de
projet, quelques commandes, un environnement complet (Airflow 3 + Postgres) sur le poste. Ici deux
commandes suffisent, `astro dev start` et `astro dev stop` ; **tout le reste est piloté par
`./dev.sh`** (§3.2).

**Ce qui tourne vraiment** : runtime `3.3-12` = Airflow **3.3.2+astro.3** sur **Python 3.14** — le
`-12` est le *patch du runtime Astro*, pas la version de Python. Python visé par le paquet :
**3.12 → 3.14** (le runtime 3.3 les supporte tous les trois, 3.14 par défaut). La wheel est
`py3-none-any` : **une seule** wheel pour les trois versions, aucun build par interpréteur.

**Héritage** 🎄 — ce dépôt s'appelait `airflow-advent-calendar` : il part de l'[airflow-advent-calendar][tamara]
de **Tamara Fingerlin** ([son article][tamara-article]), 24 DAGs qui ouvrent 24 fenêtres de décembre
dans l'UI Airflow. Le volet advent est **sorti du dépôt le 2026-11-09** (il vit chez elle, plus dans
`git log --diff-filter=D -- plugins/ dags/day_1.py`). Ce qui reste de lui est structurel, pas
nostalgique : la mécanique « un état lu en base → un rendu custom dans l'UI, sans toucher au cœur
d'Airflow », l'association `react_apps` + `fastapi_apps`, le bundle servi par le plugin, les
`externals` vers les librairies de l'hôte — et le `bun`. Merci Tamara 🙏

---

## 2. Créer un plugin React pour Airflow 3

### 2.1 Deux moitiés

Un plugin Airflow 3 « avec écran », c'est :

1. **une app FastAPI** (Python) déclarée via `fastapi_apps` : elle sert l'API de données **et** le
   fichier JS du widget ;
2. **un bundle React** (JS) déclaré via `react_apps` : l'UI d'Airflow le charge avec un `import()`
   natif et affiche le composant trouvé sur `globalThis` (nommé d'après le `name` du plugin,
   fallback `globalThis.AirflowPlugin`).

L'app FastAPI est **montée à la racine** de l'URL d'Airflow sous son `url_prefix` (ici
`/dag-gantt-plugin`), donc le widget la rappelle en same-origin — pas de CORS.

### 2.2 Le build : webpack + bun

Le widget vit dans `js/` (JSX) et compile en **un seul fichier** `js/dist/dag-gantt-widget.js`, que
le hook de build hatchling **embarque dans le paquet Python** (`airflow_dag_gantt/static/`, §4.2).
`bun` tient lieu de npm — même écosystème, plus rapide (`bun.lock` fige les versions) :

```bash
cd js
bun install      # une fois (webpack/babel : uniquement pour le build)
bun run build    # → js/dist/dag-gantt-widget.js
bun run dev      # idem, en --watch et non minifié
```

> ⚠️ Ce qui précède est le cycle de **livraison** (bundle → wheel → image). Pour **travailler**, ne
> jamais repayer ce cycle : `./dev.sh watch` pousse le bundle dans le conteneur qui tourne en ~1,2 s,
> sans restart ni wheel (§3.2).

### 2.3 Le mécanisme « externals + globalThis »

L'UI d'Airflow 3 **expose ses propres bibliothèques** sur `globalThis` (`React`, `ChakraUI`,
`ReactRouterDOM`…). Grâce aux `externals`, notre bundle ne contient **aucune librairie** (~12 Ko) et
consomme celles de l'hôte : mêmes versions, **mêmes couleurs et composants Chakra que l'UI native**
— branding d'entreprise compris.

```js
// js/webpack.config.js
externals: {
  react: 'React',                    // window.React fourni par l'UI Airflow
  '@chakra-ui/react': 'ChakraUI',    // idem — et le thème de l'instance
  'react-router-dom': 'ReactRouterDOM',
}
```

Un faux plugin de 10 lignes suffirait : un composant, un `index.js` qui fait
`globalThis['Mon Nom'] = MonWidget;`, et côté Python
`react_apps = [{"name": "Mon Nom", "bundle_url": "/mon-plugin/mon-widget.js", …}]`.
**Piège classique** : la clé `globalThis` doit être _exactement_ le `name` du `react_apps`.

### 2.4 La journée : deux instants, pas « 00:00 → 24:00 UTC »

Ce paragraphe existe pour empêcher qu'on réintroduce le bug qu'il décrit. À l'origine, `/api/runs`
découpait la journée **en UTC** (`[D 00:00Z, D+1 00:00Z)`) pendant que le front dessinait son axe en
heures **locales** (`new Date('D 00:00:00')` = minuit du navigateur). En hiver (UTC+1), un run parti
entre 00:00 et 01:00 à Paris appartenait à la journée UTC **de la veille** : renvoyé sur une autre
page que celle où l'axe l'attendait, il **disparaissait du Gantt** — deux heures de trou en été,
aucun message, juste une barre en moins. Le seul symptôme visible était un compteur de runs qui ne
tombait pas d'accord avec l'image.

Ce qui tient aujourd'hui, en trois règles :

1. **Le navigateur est la seule autorité sur l'heure locale.** `dayWindow(date, dayEndHour)`
   (`js/src/lib/time.js`) renvoie `{ startMs, endMs }`, deux instants. `dayEndHour = 24` redonne la
   journée calendaire **à la milliseconde près** — exactement ce que le Gantt dessinait avant que la
   borne par défaut ne passe à 19 h ; `?dayend=24` (ou le sélecteur sur « Minuit ») y ramène.
2. **L'API reçoit des instants, plus jamais des « jours »** :
   `GET /api/runs?start=<ISO avec décalage>&end=<ISO avec décalage>`. Les deux bornes vont ensemble,
   un instant **sans décalage horaire est rejeté en 400** — deviner un fuseau côté serveur est
   précisément ce qui est cassé. `?date=YYYY-MM-DD` reste accepté (journée UTC, pour `curl`, les
   tests et les liens anciens) ; passer les deux, ce sont les bornes qui gagnent.
3. **La réponse renvoie la fenêtre effective** (`window.start` / `window.end`) et le front dessine
   dessus : il ne peut plus exister deux référentiels de la journée.

**L'heure de fin de journée** se lit dans l'URL : `?dayend=19`, réglable dans l'onglet ⚙️ Affichage,
et **rien d'autre** — ni variable d'instance, ni préférence enregistrée dans le navigateur. Ce que
l'URL ne dit pas n'existe pas : `dayend` absent = le défaut codé dans `DAY_END_HOUR_DEFAULT`, soit
**19 h** ; `?dayend=24` ramène la journée calendaire. La page du jour J couvre `[J-1 à H, J à H)`,
donc **la date choisie désigne la fin de la fenêtre** — le titre du Gantt rappelle les bornes dès
qu'on n'est plus à minuit, y compris par défaut. Heures proposées : **19, 24, 12, 8, 7, 6** —
et volontairement **pas 1, 2 ni 3** : c'est la fenêtre où le passage à l'heure d'été supprime ou
duplique une heure à Paris, une borne posée là deviendrait élastique deux fois par an.

Deux conséquences à accepter conscience ouverte :

- **Le fuseau n'est pas dans l'URL.** Un lien partagé montre à celui qui le reçoit **sa** journée,
  pas la mienne : ce qui voyage est « la journée du 9 », pas « le 9 à Paris ». C'est voulu — sinon
  partager un lien depuis un poste en UTC-5 ouvrirait une page moitié vide.
- **Un jour de changement d'heure fait 23 ou 25 heures.** `endMs` vient de `new Date(y, m-1, d, H)`,
  jamais de `startMs + 86 400 000` : la journée du 29 mars 2026 à Paris fait 23 h, celle du
  25 octobre 25 h, et la page suivante démarre à la milliseconde où la précédente s'arrête. Une
  constante `DAY_MS` est exactement ce qu'il ne faut **pas** réécrire ici.

Reste le repère **`00h UTC`** : avec une borne locale, la frontière du jour universel — celle
contre laquelle on compare les `run_after` de la base — n'est plus au bord de l'écran. Elle est
dessinée en `2px` de `fg` (token du thème, jamais un hex : §2.3), **étiquetée**, et traverse les
lignes de DAG sous un calque `pointer-events: none` — elle ne dérobe donc ni le clic ni le survol
d'une barre. En face, les crans de 4 h alignés sur minuit local ne sont plus de simples encoches : ils
traversent le corps du graphique **en pointillé**, et y sont les seuls traits — les graduations de
l'échelle, elles, suivent la fenêtre affichée mais restent dans leur bandeau. L'essayage a été fait :
descendre aussi ces graduations doublait le nombre de traits et faisait perdre ce que le repère a à
dire (« où est midi ? », quelle que soit la borne de journée).

---

## 3. Développement local

### 3.1 Démarrer

```bash
# Prérequis : Astro CLI (≥ 1.34) + Docker — et bun seulement pour rebuilder le frontend.
cp .env.example .env                 # nom d'instance + thème UI (.env n'est jamais versionné)
./build.sh                           # bundle JS + wheel dans dist/  (§4.2)
astro dev start                      # l'image du projet installe la wheel (voir Dockerfile)
prek install --hook-type pre-commit --hook-type pre-push   # optionnel : les contrôles automatiques (§3.5)

astro dev run dags unpause gantt_demo_finance
astro dev run dags unpause gantt_demo_quality
astro dev run dags trigger gantt_demo_slow   # ~3 min : une barre « running » qui s'étire
```

Puis **Parcourir → Dag Gantt** 🎉. Il n'y a **plus de dossier `plugins/`** (ni `include/`) dans ce
dépôt : le plugin vient du paquet, donc plus de « je modifie le fichier et je redémarre ».

### 3.2 `./dev.sh` : trois lois physiques, mesurées

Deux moitiés, deux vitesses — c'est ça qui structure le dev (chiffres mesurés sur ce poste) :

| Ce que vous changez | Ce qui doit recharger | Délai |
| --- | --- | --- |
| **JS/JSX** (`js/src/`) | rien côté Airflow : `api.py` sert le bundle par `FileResponse`, **relu à chaque requête** (+ `cache-control: no-cache`) → `astro dev restart` inutile | **1,2 s** + refresh navigateur |
| **Python** (`api.py`, `plugin.py`) | le **processus** : Airflow ne charge les entry points qu'au démarrage | **8,5 s** |
| **`pyproject.toml` / `Dockerfile`** | l'image entière | **~20 s** |

```bash
./dev.sh watch             # terminal 1 : webpack --watch + copie auto à chaque compile
./dev.sh js                # ou à la main : bundle (1,2 s) → Ctrl+Shift+R
./dev.sh py                # .py → site-packages + restart api-server ; --all = 4 processus
./dev.sh full              # ./build.sh + astro dev restart ← LA VÉRITÉ, avant de committer
./dev.sh whl               # wheel construite ici + installee dans le conteneur qui tourne :
                           # teste LE PAQUET (--container <nom> / --venv / --no-restart)
./dev.sh url               # URL directe de l'api-server (le port change à chaque restart)
./dev.sh api 2026-11-09    # le contrat JSON sans ouvrir le navigateur
./dev.sh logs              # journal de l'api-server
./dev.sh seed              # échantillon de runs de démo dans la base visée (--days N / --report / --purge)
```

**`./dev.sh seed` — de quoi voir quelque chose.** Trois DAGs de démo ne montrent rien : la valeur de
la vue est la densité. Le script (`tools/seed_gantt_demo.py`) écrit ~100 DAGs et ~480 runs par jour
sur quatorze jours — 6 600 lignes en ~7 s, déterministes (aucun `random`), avec ~10 % d'échecs, des
barres qui chevauchent minuit, et une dizaine de `running` sur la journée en cours. Les modes de
déclenchement sont mélangés (~85 % programmés, ~10 % à la main, ~5 % par asset) et le `run_id` porte le
même préfixe que le mode — sinon l'infobulle n'afficherait que des ⏰. Les noms sont
inventés (`gantt_collecte_capteurs`, `gantt_edl_par_004`, `gantt_spark_meteo`…) et **un DAG sans
fichier derrière** : le Gantt les affiche, la page native d'un DAG de démo répond 404. Le tag est
l'étape du pipeline (`collecte`, `normalisation`, `ingestion`, `spark`, `edl`, `enrich`, `monitoring`).
Le groupement par défaut étant la détection par fréquence, l'échantillon dessine directement ces
groupes d'étapes — c'est ce qui ressemble à une plateforme réelle.
Ne pas ajouter de tag commun à tout l'échantillon : le groupement retient le tag le plus fréquent, une
marque « démo » partagée par les 100 DAGs écrasait les étapes et fondait la vue en un seul groupe.
`--purge` efface par la liste des `dag_id`, jamais par un tag.

**`./dev.sh whl` peut installer à côté, pas dessus.** Sur un conteneur dont le `site-packages` n'est
pas inscriptible, `pip install` se rabat sur `~/.local/lib/pythonX/site-packages` : le paquet de
l'image reste chargé **aussi**, et comme Airflow enregistre le plugin trouvé en premier (`Plugin
'dag_gantt' already registered, skipping`), c'est l'ancien qui fournit la route d'UI. Symptôme
mesuré le 09/12 : `/api/runs` neuf et fonctionnel, `/plugin/dag-gantt` en « Page Not Found », et le
bundle cherché sous `~/.local` (404). Sur ce type de conteneur, rester sur `./dev.sh js` + `py`, qui
écrivent dans le paquet déjà chargé.

`dev.sh` retrouve **lui-même** le bon conteneur (celui dont le `dags/` monté est celui de ce dépôt)
quand plusieurs environnements `astro dev` tournent en parallèle.

Le composant React n'a **pas** de HMR, et ce n'est pas un accident : `bundle_url` est monté par l'UI
Airflow qui remonte le widget à chaque navigation, donc un refresh à 1,2 s vaut un Fast Refresh — et
un webpack-dev-server du poste dupliquerait une **seconde** instance de React dans la page (les
`externals` viennent de l'hôte, §2.3). Le vrai goulot reste le restart Python : 8,5 s, pas 2 minutes.

> ⚠️ Conséquence vérifiée au `MutationObserver` (plan [`20261112_03`](plans/20261112_03_ruban-referme-par-l-hote.md)) :
> l'hôte recrée le composant **quand ça l'arrange**, pas seulement à la navigation — un panneau
> d'interface ouvert dans un `useState` local se refermait donc « tout seul » au premier clic après
> un `ctrl+R`. Loi qui en découle : **tout état non partagé ne doit pas vivre dans le composant**.
> C'est ce que font `hooks/useRibbon.js` (onglet ouvert, store de module) et `hooks/useRuns.js`
> (runs des dernières journées, cache LRU de 5 jours) : au remontage, le Gantt se redessine depuis
> la mémoire et se rafraîchit en tâche de fond, au lieu de faire défiler « Loading… » — le « hic-up »
> visible. Même gain sur le ⬅️/➡️ : une journée déjà vue revient instantanément. Et `useUrlSync`
> n'écrit plus dans l'URL au montage, pour ne pas offrir une navigation — donc un remontage — à
> l'hôte pour rien.

> ⚠️ `js`, `watch` et `py` écrivent **dans le conteneur** : c'est **jetable**. Un `astro dev
> restart`/`kill` ou un rebuild remet la wheel d'origine — d'où `./dev.sh full` avant de committer.
> Cas tordu vérifié : si le dernier `dev.sh js` arrive **après** le dernier `./build.sh`, le restart
> suivant ré-installe la wheel d'avant le correctif — le navigateur obtient un bundle
> *neuf-et-vieux* (nouvelles fonctions présentes, correctif absent, **aucune erreur console**).
> Règle : après la dernière modif JS, le dernier mot est à `./build.sh`, jamais à `dev.sh js`.
> Le bundle de la loop courte est celui de `webpack --mode development` (non minifié, stack traces
> lisibles) : il n'est pas comparable à celui de `./build.sh`.

> ⚠️ Deux particularités vérifiées : `astro dev pytest` est cassé par le thème JSON multiligne de
> `.env` (refusé par `docker run --env-file`) → lancer `pytest` soi-même (§3.4) ; et un **nouveau**
> fichier de DAG n'est pas détecté à chaud (`dag_discovery_safe_mode`) →
> `docker restart <projet>-dag-processor-1`.

### 3.3 Où vit quoi

```text
pyproject.toml                    métadonnées du paquet + entry point airflow.plugins (py 3.12 → 3.14, version lue du tag)
LICENSE                           MIT — embarquée dans le wheel (`license-files` du pyproject)
hatch_build.py                    hook : câble js/dist → src/airflow_dag_gantt/static
build.sh                          purge dist/ + bun run build + uv build --wheel → dist/*.whl
dev.sh                            la loop courte, ci-dessus
Dockerfile                        runtime Astro + pip install de la wheel LOCALE (valide l'entry point)
.github/workflows/ci.yml          lint py + santé React + résolution 3.12/3.13/3.14 + build & tests (py 3.14)
renovate.json                     bumps py/uv, js (bun) et actions GitHub épinglées par SHA, sans automerge
src/airflow_dag_gantt/{plugin,api}.py   DagGanttPlugin (entry point) + app FastAPI/SQLAlchemy
src/airflow_dag_gantt/static/     le bundle, copié au build (gitignoré)
js/                               sources React (webpack + bun, externals globalThis)
  src/lib/                        fonctions pures, zéro React : temps/fenêtre (`time.js`),
                                   agrégation (`aggregation.js`), tags & groupes (`grouping.js`),
                                   dérivations (`view.js`), texte des infobulles (`tipText.js`),
                                   réglages (`constants.js`) — et `host.js`, **le seul fichier
                                   qui touche l'hôte** (Chakra + React Router de `globalThis`)
  src/hooks/                      logistique : `useRuns` (fetch + refresh + horloge),
                                   `useChartWidth` (ResizeObserver), `useHoverTip` (tooltip
                                   délégué), `useUrlSync` (URL partageable), `useRibbon` (onglets)
  src/components/                 rendu : `GanttChart` (chargement / vide / gantt groupé ou à plat,
                                   + le calque `pointer-events: none` des repères verticaux),
                                   `GridGuides` (les traits de grille), `Bar`, `DagRow`, `GroupHeader`,
                                   `TagBadge` (étiquette-lien), `TimeScale`, `RunningNowLine`,
                                   `StateLegend`, `HoverTip`, `Select`, `ControlRibbon`
  src/DagGanttWidget.jsx          le **conteneur** : état de la vue, `useMemo` de dérivation,
                                   assemblage (l'état vit là, les composants reçoivent des props)
dags/gantt_demo.py                3 DAGs de démo (success / failed / running, tags)
tests/test_plugin_packaging.py    entry point, URLs, bundle, contrat d'API (bornes incluses), version lue du tag
plans/                            plans d'architecture (dont les choix de distribution §5)
```

### 3.4 Tests

```bash
cd js && bun install && bun run test && bun run test:dom && cd ..   # ~500 assertions JS, ~2 s
bunx react-doctor@0.9.22          # santé du front : score + pièges React (0,4 s à chaud, 3 s à froid)
./build.sh
uv venv .venv && uv pip install --python .venv/bin/python dist/*.whl pytest httpx
AIRFLOW_HOME=$PWD/.airflow-home .venv/bin/airflow db migrate    # 2 s sur sqlite
AIRFLOW_HOME=$PWD/.airflow-home .venv/bin/pytest -q -rs tests    # → 12 passed
```

Côté JS, deux étages, parce qu'ils ne prouvent pas la même chose :

- **`bun run test`** — cinq fichiers sur `js/src/lib/`, la partie du front testable **sans
  navigateur ni React** (zéro dépendance ; `node js/test/xxx.test.mjs` marche aussi, Node ≥ 23
  détecte l'ESM du `.js`, à un avertissement `package.json#type` près) :
  `aggregation.test.mjs` (43 tests : ce qui est fusionné, la couleur d'un bucket, ses bornes,
  son lien — donc le **lien d'une journée à borne décalée**, qui doit pointer sur la fenêtre réellement
  affichée — et la géométrie d'une barre), `time.test.mjs` (formats, fenêtre auto/journée, plancher de
  3 h, graduations alignées sur les heures rondes, et tout ce qui touche à la **journée à borne** :
  `dayWindow` à minuit et à 19 h, contiguïté de deux pages, jours de 23 et 25 h, `utcMidnights`,
  dédoublonnage des crans de 4 h), `grouping.test.mjs` (tag principal, étapes prioritaires, « autre »
  en dernier), `tipText.test.mjs` (le contenu de l'infobulle : **13 tests** sur ce qui s'y dit et ce
  qui ne s'y dit plus — un titre **séparé** (donc en gras), une durée tronquée jamais arrondie à la
  hausse, des modes de déclenchement combinés, aucun `run_id`), `view.test.mjs` (filtres, compteurs
  hors état, tri des lignes, granularité `auto`, runs fusionnés dans la même tranche, aller/retour
  URL ⇄ vue **y compris `dayend`**).

  `time.test.mjs` **fixe `process.env.TZ = 'Europe/Paris'`** en première ligne. Un test de changement
  d'heure écrit sur le fuseau de la machine se tait en CI (les runners sont en UTC) : il passe, et ne
  prouve rien. Le fuseau est donc un ingrédient du test, pas une hypothèse sur l'hôte.
- **`bun run test:dom`** — `js/test/render.test.mjs` monte **le vrai composant** dans un DOM
  (happy-dom, seule dév-dependance ajoutée pour ça ; la wheel ne change pas) sur **1127 runs** et
  compte ce qui est rendu : `bin=off` → 1127 barres, buckets 5 min → **170**, auto → **30**, un seul
  tooltip, des liens sur le nom du DAG, les runs uniques et les buckets (journée, sans état) et les
  **six traits de 4 h** qui traversent le corps — et rien d'autre (une journée calendaire ne doit pas
  les voir disparaître derrière les graduations de l'axe) et les **tags cliquables** —
  clic simple qui filtre sans naviguer, `Ctrl`+clic qui laisse la main au navigateur, et le fait
  qu'aucun de ces clics ne doit faire quitter la page du Gantt. Les externals de
  production (`@chakra-ui/react`, `react-router-dom`) y sont stubbés comme l'hôte les fournit, et le
  test **échoue sur le moindre avertissement React** — une clé dupliquée ne doit pas survivre behind
  un rendu « qui s'affiche quand même ». Il vérifie aussi le **contrat de bout en bout** de la journée
  à borne (`?dayend=19`) : la requête `/api/runs` doit partir avec les instants `[veille 19:00,
  jour 19:00)` calculés par le navigateur, afficher `00h UTC` sur l'axe et les bornes dans l'en-tête —
  et, **réglage par défaut** (aucun `?dayend=`), demander la même fenêtre à 19 h avec ses bornes au
  titre, tandis que `?dayend=24` redemande **exactement** la journée calendaire, à la milliseconde près.
  Le harnais épingle `dayend=24` à ses montages : ses fixtures courent de 09:00 à 23:00 et la moitié
  de l'activité sortirait de la page par défaut.

Trois pièges évités par ces quatre lignes : installer **la wheel** et non `-e .` (l'editable échoue
sans `DAG_GANTT_JS_DIR` et, surtout, ne teste pas l'artefact livré) ; `httpx`, requis par
`fastapi.testclient`, sans quoi le test du contrat d'API **se tait** au lieu d'échouer ; une
métadatabase, sans quoi `test_api_runs_contract` se skip (il sonde la vraie table `dag_run`) — d'où
le `db migrate` et le `-rs` qui garde les skips visibles.

**Le scan `react-doctor`** ([`js/package.json`](js/package.json), projet détecté sur `js/`) ne teste
pas le comportement : il relit le code comme le ferait un relecteur React, et attrape ce que les
tests laissent passer — un hook appelé dans une condition, un `useMemo` dont la dépendance est
oubliée (écran figé sur des données périmées, **sans erreur en console**), un `useState(f())` qui
recalcule à chaque rendu, une fonction qui sait trop de choses à la fois. Lancé depuis `js/` :

```bash
bunx react-doctor@0.9.22 --verbose  # 0.9.22 (la version du hook et de la CI) : 29 fichiers, ~40 ms de scan
```

Ce qu'il reste à savoir quand il grogne : `why src/Fichier.jsx:42` explique **pourquoi** la règle a
tiré à cet endroit précis, et `rules explain <règle>` renvoie la recette de correction canonique.
La sévérité qui rougit est écrite dans le hook et dans la CI (§3.5) : les fautes de type « Bugs »
bloquent, les avertissements restent des avis tant qu'il en reste un.

### 3.5 `prek` : les mêmes contrôles qu'en CI, avant le commit et avant le push

[`.pre-commit-config.yaml`](.pre-commit-config.yaml), lu par [prek](https://github.com/j178/prek)
(drop-in compatible `pre-commit`), rejoue **les commandes de la CI et de `./build.sh`** — pas de
simples équivalents :

| Hook | Commande | Étage |
| --- | --- | --- |
| `ruff-check`, `ruff-format` | `uvx ruff@0.16.1 check .` puis `format --check .` (job `lint` de la CI) | commit |
| `js-tests` | `bun run --cwd js test` — tests purs de `js/src/lib/` (agrégation, temps/fenêtre, tags/groupes, dérivations) | commit, si `js/` change |
| `js-tests-dom` | `bun run --cwd js test:dom` — le composant monté sur 1127 runs dans un DOM | idem |
| `js-react-doctor` | `bunx -y react-doctor@0.9.22 --staged --no-score --no-supply-chain` — santé React de l'index seulement (job `react-doctor` de la CI) | idem |
| `js-lockfile` | `bun install --cwd js --frozen-lockfile` — `bun.lock` cohérent avec `package.json` | idem |
| `js-bundle` | `bun run --cwd js build` — le bundle réellement livré | idem |
| `wheel-build` | `./build.sh` — bundle **puis** wheel | `pre-push` + `manual` |

```bash
prek install --hook-type pre-commit --hook-type pre-push   # une seule fois par clone
prek run --all-files                          # ~3 s à chaud, tout le JS compris
prek run --hook-stage manual --all-files      # + la wheel, ~6 s
```

Deux choix valent l'explication :

- **`./build.sh` à l'étage `pre-push`** : la loi de §3.2 — « après la dernière modif JS, le dernier
  mot est au build, jamais au bundle poussé à chaud dans le conteneur » — devient mécanique. Le push
  reste **entièrement manuel** : aucun hook ne pousse quoi que ce soit (jamais de `git push` ici), il
  est seulement garanti qu'un artefact reconstruit précède. Sortie de secours assumée :
  `git push --no-verify`.
- **`repo: local` + `language: system`** : bun, uv et ruff sont déjà des prérequis du dépôt (§3.1) —
  donc aucun hook amont à cloner, pas de redescente réseau à chaque commit. Et `pass_filenames: false`
  partout : ces commandes portent sur le dépôt, passer les noms en argument tromperait webpack (qui
  les prendrait pour des points d'entrée).
- **`react-doctor` est la seule exception au « zéro réseau »**, et elle est mesurée : `--staged` ne
  scanne que l'index (**0,4 s une fois le paquet en cache bun**, 3 s la première fois d'une journée)
  et **sort en 0 quand aucun fichier JS n'est indexé** — un commit de markdown ne le paie pas.
  `bunx` est choisi plutôt que `npx` parce que bun est déjà l'outil du dépôt (§3.1, `./build.sh`,
  tous les hooks JS) et que le job CI lance la même commande ; `npx` mesurait 1,5 s à chaud et
  13 s à froid sur le même projet. Si l'aller-retour au registre devient agaçant, la sortie propre
  est de passer `react-doctor` en `devDependency` de `js/` (`bunx react-doctor --staged`, version
  verrouillée par `bun.lock`, hors ligne). Le hook est
  bloquant sur les **erreurs** seulement (`--blocking error`), exactement comme le job CI — les
  avertissements s'affichent sans empêcher le commit, et on durcira en `warning` le jour où le front
  n'aura plus rien à signaler.

La CI garde la main : les hooks accélèrent la boucle locale, ils ne **prouvent** rien — seule la wheel
construite en CI est installée (§4.2).

---

## 4. Le paquet pip

### 4.1 Pourquoi un paquet et pas `plugins/`

Le plugin est déclaré par un entry point, que `airflow.plugins_manager` charge **au démarrage de
chaque composant** :

```toml
[project.entry-points."airflow.plugins"]
dag_gantt = "airflow_dag_gantt.plugin:DagGanttPlugin"
```

| | dossier `plugins/` | **paquet pip** (ce plugin) |
| --- | --- | --- |
| atteint l'`api-server` en Kubernetes | ❌ montage absent → page vide | ✅ installé dans l'image, donc sur tous les pods |
| versionné, dépendances déclarées | ❌ | ✅ `0.4.0`, `apache-airflow>=3.1` |
| consommable par un autre projet | ❌ copie de fichiers | ✅ wheel + `uv pip install --no-deps` |

C'est la réponse au bug d'origine : en K8s, le montage de `plugins/` n'atteignait pas l'`api-server`
et la page restait vide. (Contournement non retenu : `extraVolumes` du Helm Chart pour monter le
dossier — non versionné et restart à chaque changement.)

### 4.2 Builder, installer

```bash
./build.sh    # → dist/airflow_dag_gantt-0.4.0-py3-none-any.whl  (LA seule wheel de dist/)
uv pip install --no-deps ./dist/airflow_dag_gantt-0.4.0-py3-none-any.whl
```

Quatre détails qui font la différence :

- le hook `hatch_build.py` **refuse** de produire une wheel sans bundle → pas d'UI silencieusement
  cassée (`DAG_GANTT_JS_DIR is required…`). Corollaire : `pip install git+ssh://…` **échoue**, et
  c'est voulu — une machine qui installe n'exécute **aucun** code de build ;
- `artifacts = ["/src/airflow_dag_gantt/static/*"]` : `static/` est gitignoré, sans cette ligne hatch
  l'exclurait de la wheel ;
- `build.sh` fait `uv build --wheel` : l'sdist est écrit avant la wheel, un échec du hook
  laisserait un `.tar.gz` orphelin dans `dist/`. **Mais un `uv build` sans `--wheel` construit la
  wheel depuis l'sdist dépaqueté**, où `DAG_GANTT_JS_DIR` ne remonte pas : le bundle doit donc
  **voyager dans l'sdist** (`artifacts = ["/js/dist/*"]` sur la cible `sdist`) et le hook retombe
  sur `js/dist/` quand la variable d'env est absente. Bénéfice : l'sdist s'installe sans bun ;
  seul un dépôt **sans** `js/dist` (un `pip install git+…`) refuse encore le build, et c'est voulu ;
- `build.sh` **purge `dist/*.whl`** : avec deux wheels, le `pip install …-*.whl` du `Dockerfile`
  reçoit deux arguments et le build Astro casse. Piège vu, pas théorique, juste après un bump.

> ⚠️ **`pip install airflow-dag-gantt` n'est pas une commande de ce projet.** Sur PyPI public, ce nom
> appartient à **un autre plugin** (un autre Gantt Airflow 3, sans rapport). Donc : ne jamais
> installer ce nom depuis PyPI, et ne jamais mélanger `--extra-index-url` vers PyPI public avec un
> index interne publiant le même nom — c'est la [*dependency confusion*][dep-confusion] manuscrite.

Diagnostic à lancer **dans le pod qui affiche l'UI** :

```bash
airflow plugins --verbose
# dag_gantt | … | source : airflow-dag-gantt==0.4.0: EntryPoint(name='dag_gantt', …)  ✅
#                    (et surtout PAS de $PLUGINS_FOLDER/dag_gantt_plugin.py)
```

### 4.3 Dans une image Astro

```dockerfile
FROM astrocrpublic.azurecr.io/runtime:3.3-12
COPY dist/ /tmp/plugin-dist/
USER root                     # site-packages n'est pas writable par astro (uid 50000)
RUN pip install --no-cache-dir /tmp/plugin-dist/airflow_dag_gantt-*.whl && rm -rf /tmp/plugin-dist
USER astro
```

La wheel ne déclenche aucun build backend → **bun n'est pas requis dans l'image**, et le build n'a
besoin d'aucun egress.

> ⚠️ **Piège Astro vérifié (CLI 1.47 / runtime 3.3-12)** : la wheel ne peut **pas** passer par
> `requirements.txt`. Les hooks ONBUILD de l'image font `COPY requirements.txt .` →
> `install-python-dependencies` → **puis seulement** `COPY --chown=astro:0 . .` : la wheel est
> introuvable au moment du `pip install`
> (`error: Distribution not found at: file:///usr/local/airflow/dist/…whl`). D'où le `RUN pip
> install` **dans le Dockerfile**, qui s'exécute avant les ONBUILD — et `dist/` qui ne doit **jamais**
> être au `.dockerignore`.

### 4.4 Dépannage

| Symptôme | Cause probable | Vérifier |
| --- | --- | --- |
| `airflow plugins` ne liste pas `dag_gantt` | wheel absente de **ce** pod | `pip show airflow-dag-gantt` |
| listé, mais page vide / bundle 404 | `static/` hors de la wheel, ou `BUNDLE_PATH` mal pointé | `python -c "import airflow_dag_gantt as p,pathlib;print(list((pathlib.Path(p.__file__).parent/'static').iterdir()))"` |
| entrée de menu absente | `lazy_load_plugins=True` **ou** `react_apps[0].name` ≠ clé `globalThis` (`'Dag Gantt'`) | `airflow config get-value core lazy_load_plugins`, console du bundle |
| un `plugins/*.py` résiduel **éclipse** le paquet | **premier nom gagné** | `airflow plugins --verbose` montre la source gagnante → supprimer le résidu |
| correctif « marche en local puis disparaît » — ou bundle *neuf-et-vieux* : nouvelles fonctions visibles, dernier fix absent, **console propre** | les copies de `./dev.sh js`/`py` vivent **dans le conteneur**, et le restart ré-installe la wheel de `dist/` — si elle précède la dernière modif JS, l'ancien bundle revient | `grep -c <motif-du-fix> <bundle servi>` vs `js/dist/…js` ; puis `./build.sh` + `./dev.sh full` |

---

## 5. Limites et pistes

Ce dépôt est la maison d'un plugin, **pas d'une plateforme**. Hors POC, et assumé :

- **publication** (Release GitHub, TestPyPI, PyPI, Nexus) : le seul consommateur du plugin est la
  propre image du projet, via `COPY dist/`. Un canal de distribution et ses gardes (attestations
  SLSA, immutability, Trusted Publishing, environment à revue humaine) ne payent leur loyer que
  quand **quelqu'un d'autre** installe l'artefact. La chaîne a été conçue, chiffrée en coûts et en
  risques, puis écartée : **recette complète en annexe A** de
  `plans/20261109_03_python-313-314-et-release-github.md` (tag → wheel → Release épinglée par
  `#sha256=` → attestations), y compris le fait qu'il **faudrait un autre nom** pour un index public.
- **Renovate** : `renovate.json` commité, le bot remonte `pyproject.toml` / `uv.lock`,
  `js/package.json` + `js/bun.lock` et les 5 actions GitHub épinglées par SHA — sans jamais
  merger. Reste à la main : les versions écrites dans un `entry:` de hook (`uvx ruff@…`,
  `bunx react-doctor@…`). Le vrai risque de ce dépôt reste **npm/bun** — ce que produit webpack
  s'exécute dans l'UI Airflow — et il est tenu par `js/bun.lock` versionné + `--frozen-lockfile`
  en CI.
- **matrice multi-Python d'exécution** : la CI prouve la **résolution** des métadonnées en
  3.12/3.13/3.14 et **l'exécution** en 3.14 (la version du runtime). Tester la borne basse
  (`airflow 3.1` × Python 3.12) demanderait les `constraints-*` d'Airflow, donc trois environnements
  complets.

- **l'heure de fin de journée ne se mémorise nulle part par personne** : ni variable d'instance, ni
  préférence en base, ni `localStorage`. Une page ouverte sans `?dayend=` dessine la borne par défaut
  — 19 h, la fin de la journée de travail, et donc la page du **lendemain** dès 19 h passées — même si
  la page d'avant était à minuit. Volontaire : un seul porteur de la borne (l'URL) écarte le « pourquoi
  est-ce que ça s'ouvre à 19 h chez toi et à minuit chez moi », et le défaut est le même pour tout le
  monde parce qu'il est codé dans le bundle, pas réglé sur un poste. Le « Minuit » historique reste un
  réglage comme un autre : `?dayend=24` se partage et se met en favori (§2.4).
- **le groupement est en détection par fréquence** : `DEFAULT_STAGES` est vide, le champ « Ordre
  des groupes » démarre donc vide. Une liste d'étapes est **exclusive** (`primaryTagOf`), donc un
  DAG que l'instance n'a pas taggé avec l'une d'elles tombe dans « autre » : la remplir est une
  décision sur le référentiel de tags de l'instance, pas un réglage d'affichage — le champ
  ⚙️ Affichage (`?stages=…`) reste l'endroit pour la poser à la volée et la partager en lien.

Pistes produit : durcir l'API (`GetUserDep`), fenêtre glissante multi-jours, surcouche « criticité »
par tag, panneaux `dashboard`, validation sur le Helm Chart officiel [apache/airflow][helm-airflow]
(détails dans `plans/`).

Côté frontend : si un jour le widget réclame un vrai HMR, la piste n'est **pas** un dev-server qui
sert le bundle (deux React dans la page, §2.3) mais un `bundle_url` pointant vers une URL du poste,
avec les `externals` servis par une page hôte qui singe l'UI Airflow — à chiffrer avant d'aimer.

---

_Environnement de référence : Astro Runtime `3.3-12` (Airflow 3.3.2+astro.3, Python 3.14.10),
également validé sur un second projet Astro vierge consommant la wheel._

[tamara]: https://github.com/TJaniF/airflow-advent-calendar
[tamara-article]: https://medium.com/tamarafingerlin/airflow-advent-calendar-61112ec5049a
[dep-confusion]: https://blog.trailofbits.com/2019-04-02/attackers-can-leverage-name-confusion-to-hijack-private-packages/
[helm-airflow]: https://github.com/apache/airflow-helm
