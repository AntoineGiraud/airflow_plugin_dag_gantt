# Infobulles allégées (DAG en gras), grille verticale visible, tags cliquables, ligne survolée

## Context

Trois peaufinages demandés, devenus **quatre** (capture du 10/12, vue groupée par tag) :

1. **Infobulles** : nom du **DAG en gras**, seulement **date+heure de départ** et **durée
   « ⏱️ 41 min »**, plus de **run_id**, garder un **récap du déclenchement**
   (▶️ manuel / 🤖 asset / ⏰ programmé).
2. **Barres verticales toutes les 4 h** : l'utilisateur ne les voit **pas du tout**.
   Cause identifiée (ci-dessous) : elles sont dessinées en `border.subtle` = **gray.50** et
   uniquement dans le bandeau d'échelle de 30 px — jamais dans le corps du Gantt.
   Verdict utilisateur : « mettre un gris clair genre #ccc, mais que ça se voit ».
3. **Tags cliquables** : clic = filtrer le Gantt sur ce tag, **Ctrl+clic = liste native des DAGs**
   sur ce tag (réponse utilisateur).
4. **Ligne survolée surlignée** (« souvent je ne sais pas trop quelle barre est qui ») : fond de la
   ligne du DAG au survol. Choix utilisateur : surligner **la ligne survolée seulement**, en
   `bg.emphasized`.

### Décisions prises avec l'utilisateur

| Sujet | Choix |
|---|---|
| Clic sur un tag | clic simple = filtre local `?tag=`, Ctrl/maj+clic = `/dags?tags=<tag>` (nouvel onglet) |
| Grille verticale | **visible** (token `border.emphasized`, environ gray.300 / gray.700), pas un fil grisâtre |
| Bulle d'un bucket | titre + récap déclenchement + départ + durée + **répartition par état** ; **plus de liste de run_ids** |
| Durée | **arrondie en minutes** : `⏱️ 41 min`, `⏱️ 1 h 05` au-delà de l'heure, `⏱️ 32 s` sous la minute |
| Ligne survolée | surlignage de la ligne **entière** (nom + zone de temps), `bg.emphasized` = gray.200 en clair / gray.800 en sombre — l'équivalent tokenisé du « #ccc » |

### Coût perf du surlignage (la question posée) : **nul, à condition de ne pas le faire en React**

Un `useState` de `hoveredDagId` aurait été la mauvaise réponse : la souris balaie des dizaines de
lignes par seconde, chaque changement ferait re-render le conteneur et re-réconcilier l'arbre du
Gantt. Or **le navigateur sait déjà faire ça tout seul** avec un `:hover` sur le conteneur de la
ligne — posé ici par `_hover={{ bg: 'bg.emphasized' }}` sur le `Flex` de `DagRow`, que Chakra
compile en règle CSS. Aucun `useState`, aucun `addEventListener`, aucune prop descendue,
`React.memo` de `DagRow` intact : le coût est une peinture locale (une ligne, ~1100 × 20 px), pas
une mise à jour des 1 127 barres. **C'est la seule des quatre demandes qui touche la perf, et elle
ne la touche pas.**

### Ce que ça retire, assumé

- Le `run_id` disparaît de l'infobulle : la barre **reste le lien** vers la grille du run
  (`barHref`, `js/src/lib/aggregation.js`) — c'est par là qu'on récupère l'identifiant.
- La ligne `tags: …` de la bulle disparaît aussi (le strict « départ + durée » demandé) : les tags
  se lisent dans la ligne, et deviennent cliquables.

## État des lieux (code)

### Infobulle — pas de gras possible tant que le contrat est une chaîne

- Un **seul** tooltip pour tout le Gantt, posé par délégation (`js/src/hooks/useHoverTip.js`, clé
  `data-gk`), texte construit **à la demande** par `tipTextFor` (`js/src/lib/tipText.js`) —
  contrainte de perf historique (~1270 tooltips unitaires supprimés).
- `HoverTip.jsx` rend `tip.text` en une chaîne (`whiteSpace="pre-line"`) : **rien ne peut être en
  gras** → le contrat doit devenir un **contenu structuré** (`{title, meta, lines[]}`), toujours
  construit par une fonction pure.
- `run_type` est **absent de toute la chaîne de données** : `api.py` sélectionne
  `dag_id, run_id, state, start_date, end_date, logical_date`. Airflow 3.4.0 (`.venv`) :
  `DagRunType` = `backfill, scheduled, manual, operator_triggered, asset_triggered,
  asset_materialization`, **sous-classe de `str`** (sérialisable tel quel).
  `run_id` porte déjà le préfixe du type (`manual__…`, `scheduled__…`) → **filet de repli** si
  l'API ne fournit pas encore le champ (vieux paquet + bundle neuf).

### Grille verticale — pourquoi on ne la voit pas

- Deux familles de traits, **toutes deux recluses dans le bandeau d'échelle**
  (`js/src/components/TimeScale.jsx`) :
  - `ticks` (`buildTicks`) : `borderLeft 1px border.subtle` → **gray.50**, quasi invisible ;
  - `marks` (`buildMarks`, `MARK_HOURS = [0,4,8,12,16,20]`) : même couleur, hauteur
    `MARK_LINE_HEIGHT = 5px` → une simple encoche.
- Dans le **corps** du Gantt, le calque absolu de `GanttChart.jsx` ne dessine que `UtcGuides`
  (minuit UTC) et `RunningNowLine`. **Aucune ligne verticale ne traverse les DAGs.**
- Avec la borne par défaut à 19 h, `ticks` est **déjà** un pas de 4 h calé sur 19 h
  (19/23/03/07/11/15) et `marks` un pas de 4 h calé sur minuit (0/4/8/12/16/20) : les deux familles
  ne se superposent jamais (`MARK_DEDUPE_MS`). Les deux sont donc « les traits des 4 h ».
- `pct` est **déjà calculé** sur chaque tick et chaque mark → les prolonger dans le corps est un
  simple map de plus, sans nouveau calcul.

### Tags cliquables — le filtre existe, il manque le déclencheur

- `tagFilter` (état de `DagGanttWidget.jsx`) → `filterRuns` → partagée dans l'URL par `viewToQuery`
  (`?tag=`) → retirable par la puce `tag` du ruban. **Zéro filtre à inventer.**
- URL native vérifiée dans le bundle de l'hôte
  (`.venv/…/airflow/ui/dist/assets/index-CzHXtpBx.js`) : l'enum des clés d'URL expose
  `tags` / `tags_match_mode`, et l'hôte fabrique déjà `/dags?owners=…`, `/dags?scheduling_state=…`
  → **`/dags?tags=<tag>` est la bonne forme** (à confirmer une fois en navigateur).
- **Piège DOM** : `GroupHeader` est un `<button>` (`Flex as="button"`, clic = replier). Y nicher un
  `<button>` ou un `<a>` = imbriquation invalide → avertissement React, or
  `js/test/render.test.mjs` **échoue sur toute `console.error`**. Il faut donc que l'en-tête
  devienne un conteneur cliquable non-bouton (`role="button"` + `tabIndex` + `onKeyDown`).
- Le stub Chakra du test DOM (`mk`, `js/test/render.test.mjs:75`) ne rend `as=` que pour
  `as="button"` : un `<Badge as="a">` serait un `<span>` dans le test. D'où de vrais `<a>` autour
  des badges (même motif que `Bar.jsx`, qui pose `<a className="gk-nav">`).
- Clic géré **au niveau du badge**, pas par délégation sur le conteneur : un gestionnaire posé sur
  la zone du Gantt est trop tardif (l'en-tête de groupe, intermédiaire, aurait déjà replié).

### Ligne survolée — ce qui est déjà en place

- `DagRow` (`js/src/components/DagRow.jsx`) est **un seul conteneur** pour la colonne de gauche
  (`LABEL_WIDTH`) et la zone de temps : `:hover` sur ce conteneur couvre donc les deux d'un coup,
  et suit la souris y compris au-dessus des barres (le survol d'un `<a>` ou d'un `Box` reste un
  `:hover` sur l'ancêtre).
- Le calque des repères verticaux est en `pointerEvents="none"` : il ne coupera jamais le `:hover`.
- Un `background` posé sur la ligne se peint **sous** les barres (elles sont opaques) et sous la
  grille : l'ordre de peinture est le bon sans rien toucher de plus.
- Le bloc `<style>` unique du conteneur porte déjà `.gk-nav` : c'est là que prendra place la règle
  `.gk-tag` des badges de tag (un `<a>` natif ne peut pas recevoir de prop Chakra `_hover`). Le
  surlignage de ligne, lui, n'en a pas besoin : `DagRow` est déjà un `Flex` Chakra.

### Contrats & tests à mettre à jour

- `js/test/render.test.mjs` : attend `ALIVE · N runs · …`, `\n  manual__…` (liste de run_ids),
  `… +N autres` → **ces attentes changent** ; le compteur `links(off).length = 2 + runs.length`
  bouge (badges de tags = liens) ; le harnais (jeu de 1126 runs, `tags:['spark']`) doit gagner un
  champ `run_type` pour tester les deux icônes.
- `tests/test_plugin_packaging.py::test_api_runs_contract` : ne vérifie que les clés de premier
  niveau → ajouter une assertion sur les clés d'un run (dont `run_type`).
- Le surlignage `:hover` **ne se teste pas** sous happy-dom (la feuille de style n'évalue pas
  `:hover`) : c'est un contrôle navigateur, pas une assertion de plus dans `render.test.mjs`.
- `tools/seed_gantt_demo.py` : `RUN_TYPE = scheduled` écrit **partout** → sans mélange de types,
  ▶️ et 🤖 sont invérifiables en démo. Le `run_id` doit rester cohérent avec le type
  (`manual__…`, `asset_triggered__…`).
- `tipText.js` annonce `js/test/tipText.test.mjs` **qui n'existe pas** : le créer (le nouveau
  contenu structuré le mérite) et l'ajouter au script `test` de `js/package.json`.

## Approche

### 1. Infobulle structurée

- `js/src/lib/tipText.js` : `tipTextFor` → `tipContentFor(item)` renvoie
  `{ title: dagId, meta: <récap déclenchement (+ `· N runs` pour un bucket)>, lines: [...] }`,
  `null` si item absent. Suppression de `TIP_RUN_LINES` et de la liste de run_ids.
  Exemples de rendu cible :
  ```
  ingestion_stargate_bdf_source        ← gras
  ⏰ programmé
  08 déc. 02:58:02
  ⏱️ 41 min
  ```
  ```
  ingestion_stargate_bdf_source        ← gras
  12 runs · ⏰ programmé ×11 · ▶️ manuel ×1
  success 11 · failed 1
  08 déc. 02:58:02
  ⏱️ 41 min
  ```
- `js/src/lib/constants.js` : `RUN_TYPE_ICONS` (Map) —
  `scheduled → '⏰ programmé'`, `manual → '▶️ manuel'`, `asset_triggered` /
  `asset_materialization → '🤖 asset'`, `operator_triggered → '🖱️ opérateur'`,
  `backfill → '⏳ backfill'` ; type inconnu = **pas de ligne** (jamais de `❔` inventé).
- `js/src/lib/aggregation.js` : `runTypeOf(run)` (champ `run_type`, sinon préfixe de `run_id`,
  sinon `''`) porté sur l'item (`runTypes` = types distincts + compteurs pour un bucket, dans
  `runItem` / `bucketItem`).
- `js/src/lib/time.js` : `fmtDateTime(ms)` = `fmtDayShort` + `fmtTimeMs` (la **date** compte : la
  fenêtre par défaut chevauche deux jours calendaires), et `fmtDurationRounded(ms)`
  (`32 s` / `41 min` / `1 h 05`). `fmtDuration` reste tel quel pour les libellés **dans** les barres.
- `js/src/hooks/useHoverTip.js` : stocke `content` au lieu de `text`.
- `js/src/components/HoverTip.jsx` : rend `title` en `fontWeight="bold"` + `data-tip-title`
  (marqueur de test), puis `meta` et chaque ligne ; `whiteSpace="pre-line"` devient inutile.

### 2. API : la vraie source du type de déclenchement

- `src/airflow_dag_gantt/api.py` : ajouter `DagRun.run_type` au `select` et `"run_type"` au dictionnaire
  d'un run (normalisé en chaîne, l'enum est une sous-classe de `str`).

### 3. Grille verticale qui se voit

- Nouveau `js/src/components/GridGuides.jsx` : à partir des `ticks` et `marks` **déjà calculés**,
  des `Box` `position:absolute top:0 bottom:0 borderLeftWidth="1px"`, couleur
  **`border.emphasized`** (gray.300 en clair, gray.700 en sombre — l'équivalent tokenisé du « #ccc »
  demandé, jamais d'hex : un hex serait invisible en thème sombre, règle du dépôt README §2.3) ;
  ticks en **trait continu**, marks 4 h en **pointillé** (`borderLeftStyle="dashed"`) pour que les
  deux familles se distinguent sans jouer sur l'intensité. Marqueur `data-gk-grid` pour les tests.
- `js/src/components/GanttChart.jsx` : poser ce calque **avant** les lignes (donc **derrière** les
  barres — les barres restent lisibles, le trait ressort dans les 3 px entre les lanes), dans un
  `Box absolute left=LABEL_WIDTH right=0 pointerEvents="none"`, même gabarit que le calque déjà là
  pour `UtcGuides` (qui reste au-dessus : ce sont des repères forts).
- `js/src/components/TimeScale.jsx` : passer les `ticks` et `marks` du bandeau de `border.subtle` à
  `border.emphasized`, sinon le haut resterait invisible alors que le corps est tracé.
- `js/src/lib/constants.js` : une constante `GRID_LINE_COLOR = 'border.emphasized'` (et
  `MARK_LINE_HEIGHT` inchangé), pour que bandeau et corps tirent à la même source.

### 4. Tags cliquables

- `js/src/lib/grouping.js` (ou `view.js`) : `dagsTagHref(tag)` = `/dags?tags=<encodeURIComponent>`.
- `js/src/components/DagRow.jsx` : chaque badge devient
  `<a href={dagsTagHref(t)} data-gk-tag={t} className="gk-tag" onClick>` + `title`
  « Filtrer sur ce tag · Ctrl+clic : liste des DAGs ». Le `onClick` : si modificateur ou bouton
  autre que gauche → **laisse faire le navigateur** (nouvel onglet) ; sinon `preventDefault()` +
  `stopPropagation()` + `onFilterTag(tag)`.
- `js/src/components/GroupHeader.jsx` : l'en-tête passe de `Flex as="button"` à un conteneur
  `role="button" tabIndex={0}` avec `onClick` + `onKeyDown` (Entrée/Espace) — le `<a>` du tag est
  alors un enfant légal. `« autre »` reste inerte (ce n'est pas un tag).
- `js/src/DagGanttWidget.jsx` : `toggleTagFilter = useCallback(tag => setTagFilter(p => p === tag ? '' : tag))`,
  descendu par `GanttChart` → `GroupedRows` / `FlatRows` → `GroupHeader` / `DagRow`. **`useCallback`
  stable** : sinon `React.memo` sur `DagRow` ne sert plus à rien sur 1 127 barres.
- Badge **du tag actif** rendu en `variant="solid"` (l'information « c'est ce tag qui filtre » ne se
  devine pas sinon) : `DagRow` et `GroupHeader` reçoivent `activeTag`.
- `js/src/DagGanttWidget.jsx` `<style>` : une règle `.gk-tag{…}` (curseur, pas de soulignement,
  soulignement au survol) à côté de `.gk-nav` existante — les badges Chakra ne peuvent pas recevoir
  de prop `_hover` une fois enveloppés dans un `<a>`.

### 5. Ligne survolée

- `js/src/components/DagRow.jsx` : `_hover={{ bg: 'bg.emphasized' }}` sur le `Flex` de la ligne. La
  ligne **est déjà** un composant Chakra (contrairement aux `<a>` des barres et des badges) : la prop
  pseudo `_hover` compile en règle CSS `:hover` par l'hôte — même coût nul, mais sans inventer un nom
  de variable CSS ni un hex. `React.memo` n'y change rien : c'est du style statique.
- Filet, si `_hover` n'était pas honoré par la version de Chakra de l'hôte (à vérifier au premier
  rendu) : la règle `.gk-row:hover` dans le bloc `<style>` **déjà là** de `DagGanttWidget.jsx`, avec
  la variable du thème (forme `--colors-bg-emphasized`, à lire une fois dans les devtools). Un
  `background` posé sur la ligne se peint sous les barres : rien d'autre à toucher.
- Pas de surlignage sur `GroupHeader` : il a déjà son `bg.subtle` permanent et son clic est
  « replier », pas « regarder ».

### 6. Jeu de données de démo

- `tools/seed_gantt_demo.py` : tirer le type de façon **déterministe** (`_rand(dag_id, stamp)`,
  ~85 % `scheduled` / 10 % `manual` / 5 % `asset_triggered`) et construire `run_id` avec le même
  type (`manual__…`) — le seed est déjà sans `random` non semé, on ne casse pas cette propriété.

## Fichiers à modifier

| Fichier | Changement |
|---|---|
| `js/src/lib/tipText.js` | `tipContentFor` structuré, plus de run_ids ni de ligne `tags:` |
| `js/src/lib/time.js` | `fmtDateTime`, `fmtDurationRounded` |
| `js/src/lib/constants.js` | `RUN_TYPE_ICONS`, `GRID_LINE_COLOR` |
| `js/src/lib/aggregation.js` | `runTypeOf`, `runTypes` porté par `runItem` / `bucketItem` |
| `js/src/hooks/useHoverTip.js` | `content` au lieu de `text` |
| `js/src/components/HoverTip.jsx` | rendu titre gras + meta + lignes |
| `js/src/components/GridGuides.jsx` | **nouveau** : grille verticale corps du Gantt |
| `js/src/components/GanttChart.jsx` | calque de grille derrière les lignes, descendre `onFilterTag` / `activeTag` |
| `js/src/components/TimeScale.jsx` | traits du bandeau en `border.emphasized` |
| `js/src/components/DagRow.jsx` | badges de tags cliquables (`<a>` + `data-gk-tag`), `_hover` de la ligne |
| `js/src/components/GroupHeader.jsx` | en-tête non-`<button>`, badge de tag cliquable |
| `js/src/DagGanttWidget.jsx` | `toggleTagFilter`, `activeTag`, règle CSS `.gk-tag` (+ filet `.gk-row:hover`) |
| `src/airflow_dag_gantt/api.py` | `run_type` dans la requête et le payload |
| `tools/seed_gantt_demo.py` | types de runs mélangés, `run_id` cohérent |
| `js/test/tipText.test.mjs` | **nouveau** : contrat des contenus d'infobulle |
| `js/test/render.test.mjs` | attentes infobulle, liens de tags, grille, `run_type` dans le harnais |
| `js/test/time.test.mjs` | `fmtDateTime`, `fmtDurationRounded` |
| `js/package.json` | `tipText.test.mjs` dans le script `test` |
| `tests/test_plugin_packaging.py` | clés d'un run du payload (dont `run_type`) |
| `plans/20261210_01_…md` | ce plan |

## Réutilisation (rien de neuf là où ça existe déjà)

- Filtre par tag : `filterRuns` / `tagFilter` / puce `tag` / `?tag=` — `js/src/lib/view.js`,
  `js/src/DagGanttWidget.jsx`. **On ajoute un déclencheur, pas un filtre.**
- Positions `pct` déjà calculées par `buildTicks` / `buildMarks` (`js/src/lib/time.js`).
- Calque absolu déjà en place dans `GanttChart.jsx` (pattern de `UtcGuides`, `pointerEvents:none`).
- Motif « `<a>` + `data-nav` + `navigate()` » de `Bar.jsx` / `DagRow.jsx` pour les liens ; style
  global porté par le `<style>` unique du conteneur.
- Formats existants : `fmtDayShort`, `fmtTimeMs`, `fmtDuration` (`js/src/lib/time.js`).

## Étapes

- [x] 1. `time.js` : `fmtDateTime` + `fmtDurationRounded` (+ tests dans `time.test.mjs`).
- [x] 2. `api.py` : `run_type` dans la requête et le payload ; assertion de contrat dans
      `test_plugin_packaging.py`.
- [x] 3. `aggregation.js` : `runTypeOf` (repli sur le préfixe de `run_id`) + `runTypes` sur les items.
- [x] 4. `constants.js` : `RUN_TYPE_ICONS`, `GRID_LINE_COLOR`.
- [x] 5. `tipText.js` : `tipContentFor` (structure `{title, meta, lines}`), suppression de
      `TIP_RUN_LINES` ; nouveau `tipText.test.mjs` + entrée dans `package.json`.
- [x] 6. `useHoverTip.js` + `HoverTip.jsx` : contenu structuré, titre gras + `data-tip-title`.
- [x] 7. `GridGuides.jsx` + branchement dans `GanttChart.jsx` (derrière les lignes) + couleur du
      bandeau dans `TimeScale.jsx`.
- [x] 8. Tags cliquables : `dagsTagHref`, badges de `DagRow`, en-tête de `GroupHeader` hors
      `<button>`, `toggleTagFilter` / `activeTag` dans le conteneur, CSS `.gk-tag`.
- [x] 9. `render.test.mjs` : nouvelles attentes (infobulle sans run_id, liens de tags, `run_type`
      dans le harnais, grille présente) et compteurs de liens corrigés.
- [x] 10. Ligne survolée : `_hover={{ bg: 'bg.emphasized' }}` sur le `Flex` de `DagRow` (filet
      `.gk-row:hover` dans le `<style>` si l'hôte n'honore pas `_hover`) + contrôle en thème sombre.
- [x] 11. `seed_gantt_demo.py` : types mélangés + `run_id` cohérent.
- [x] 12. `cd js && bun run build` puis `./dev.sh all` (js + py : le champ `run_type` exige le
      restart de l'api-server) et `./dev.sh seed`.
- [x] 13. README : paragraphes infobulle / grille / tags cliquables / ligne survolée (le README
      documente chaque version, § fonctionnalités).

## Vérification

```bash
cd js && bun run test && bun run test:dom && bun run build   # purs + DOM + bundle
uv run pytest tests -k "api"                                 # contrat /api/runs
./dev.sh all && ./dev.sh seed                                # dans le conteneur qui tourne
./dev.sh api | head -20                                      # run_type présent dans le JSON
```

Contrôles visuels dans le navigateur (URL du Gantt, vue groupée, borne à 19 h) :

1. Survol d'une barre isolée → **nom du DAG en gras**, `⏰ programmé` (ou ▶️/🤖 selon le seed),
   `08 déc. 02:58:02`, `⏱️ 41 min` ; **aucun** run_id dans la bulle.
2. Survol d'une barre agrégée → titre gras, `N runs · …` avec les compteurs par type, la
   répartition `success … · failed …`, départ et durée ; pas de liste de run_ids.
3. Une barre `running` → durée qui suit, avec `(en cours)`.
4. Grille : les traits des 4 h sont **visibles** dans tout le corps, derrière les barres ; les
   traits étiquetés continus, les crans de 4 h locaux en pointillé ; thème sombre inclus
   (basculer le thème de l'hôte pour vérifier `border.emphasized`).
5. Clic sur un badge de tag (ligne ou en-tête de groupe) → les autres DAGs disparaissent, la puce
   `tag: …` apparaît, l'URL porte `?tag=…`, l'en-tête de groupe **ne se replie pas** ; re-clic sur
   le même tag → filtre retiré.
6. Ctrl+clic sur un badge → nouvel onglet sur `/dags?tags=<tag>` avec la liste native filtrée
   (si la clé d'URL n'était pas la bonne, corriger `dagsTagHref` — c'est le seul point à confirmer
   en navigateur).
7. Survol d'une ligne, **partout** (nom, badge, entre deux barres, sur une barre) : le fond de cette
   ligne seule se colore, sans à-coup pendant qu'on la balaie, et sans que l'infobulle retarde ; en
   thème sombre le fond reste lisible sous les barres vertes.
8. Les 3 hooks de pre-commit qui rougiraient sont les attendus : tests JS, tests DOM, bundle.
