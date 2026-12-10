/**
 * Rendu réel du widget dans un DOM — la partie qu'un test de fonctions pures ne peut pas prouver.
 *
 *   cd js && bun run test:dom
 *
 * Ce qui est vérifié ici, sur une journée dense synthétique (1126 runs d'un même DAG
 * sur ~14 h + 1 DAG calme) : le nombre de barres réellement rendues selon la granularité,
 * le fait qu'il n'y ait **plus un tooltip par barre**, et le comportement des rares liens
 * (nom du DAG, barres en échec) y compris la navigation SPA déléguée.
 *
 * Deux pièces détachées méritent une explication :
 *
 * - `@chakra-ui/react` et `react-router-dom` ne sont pas installés : en production ils sont
 *   fournies par l'UI Airflow via `globalThis` (webpack `externals`). Le build du test les
 *   remplace par des stubs équivalents (vrais DOM + `forwardRef`, comme le `Box` de l'hôte)
 *   et un `TooltipRoot` qui **compte** ses instances — c'est ce compteur qui prouve la
 *   suppression des tooltips unitaires.
 * - `react` et `react-dom` sont marqués `external` : si le bundle en embarquait sa propre
 *   copie, `createRoot` (notre copie) et les hooks (sa copie) ne partageraient plus le
 *   même dispatcher React — deux React dans l'arbre, exactement l'erreur que §2.3 du README
 *   explique pour le HMR.
 *
 * Les attentes ne sont **jamais chronométrées** : `settle()` attend que le DOM se taise, pas
 * un nombre de millisecondes fixé à l'avance — un `tick(80)` bien intentionné faisait
 * rougir le test sous charge alors que le rendu, lui, était bon.
 * Toute `console.error` (avertissement React inclus) fait échouer le test : un `key` dupliqué
 * ou une prop DOM invalide ne doit pas passer inaperçu derrière un rendu qui « s'affiche ».
 */
import assert from 'node:assert/strict';
import { unlinkSync, writeFileSync } from 'node:fs';
import { Window } from 'happy-dom';

/* ------------------------------- DOM ------------------------------- */

const win = new Window({ url: 'http://localhost:8080/dag-gantt?date=2026-11-10' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.navigator = win.navigator;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Element = win.Element;
globalThis.Node = win.Node;

/* -------- stubs des externals (fournis par l'hôte en production) -------- */

const CHAKRA_STUB = `
const R = globalThis.React;
const KEEP = ['className','id','style','title','href','type','value','placeholder','disabled',
  'onChange','onClick','onMouseOver','onMouseLeave','role'];
const KEEP_TEXT = ['loading','checked','htmlFor']; // props Chakra valides, non DOM : à filtrer
// Traduction fidèle des props React vers le DOM : hidden est un **booleen** (l'attribut
// est retire quand il est faux), aria-expanded / aria-pressed sont des booleens DOM
// valides rendus "true"/"false". Sans ce traitement, le test ne verrait pas les panneaux
// masqués et confondrait ouverts / fermés.
const BOOL_ATTRS = { hidden: 'presence', 'aria-expanded': 'string', 'aria-pressed': 'string' };
const domProps = (p) => {
  const out = {};
  const entries = Object.entries(p).filter(([k]) => k !== 'children' && k !== 'ref');
  for (const [k, v] of entries) {
    if (KEEP_TEXT.includes(k)) continue;
    if (Object.prototype.hasOwnProperty.call(BOOL_ATTRS, k)) {
      if (!v && BOOL_ATTRS[k] === 'presence') continue; // attribut absent
      out[k] = BOOL_ATTRS[k] === 'presence' ? '' : String(Boolean(v));
      continue;
    }
    if (k === 'data-gk-ui') {
      out[k] = String(v); // clés du ruban : tab-filters, chip-tag, state-failed…
      continue;
    }
    if (KEEP.includes(k) || k.startsWith('data-') || k.startsWith('aria-')) out[k] = v;
  }
  return out;
};
// forwardRef : le Box de l'hôte en est un, et le widget y accroche un ref (ResizeObserver).
// as="button" (puce de filtre, cases d'état, en-tête de groupe) : la légende du Gantt
// s'en sert déjà, le stub doit le rendre comme l'hôte — sinon ces contrôles deviennent
// introuvables dans le DOM du test.
const mk = (el) =>
  R.forwardRef((p, ref) =>
    R.createElement(p.as === 'button' ? 'button' : el, { ...domProps(p), ref }, p.children)
  );
export const Box = mk('div');
export const Flex = mk('div');
export const HStack = mk('div');
export const VStack = mk('div');
export const Text = mk('span');
export const Badge = mk('span');
export const Spacer = () => R.createElement('div', null);
export const Input = mk('input');
export const Button = mk('button');
export const NativeSelectRoot = mk('div');
export const NativeSelectField = mk('select');
// Le widget ne doit plus jamais instancier de tooltip unitaire : on compte.
export const TooltipRoot = () => {
  globalThis.__tooltipRoots = (globalThis.__tooltipRoots || 0) + 1;
  return null;
};
export const TooltipTrigger = mk('span');
export const TooltipContent = mk('span');
`;

const ROUTER_STUB = `
export const Link = (p) => globalThis.React.createElement('a', { href: p.to }, p.children);
export const useNavigate = () => (href) => {
  globalThis.__navigated = globalThis.__navigated || [];
  globalThis.__navigated.push(href);
};
export const useSearchParams = () => [
  new URLSearchParams(globalThis.window.location.search),
  // Le routeur réel réécrit l'URL ; ici on **enregistre** seulement, pour que le test puisse
  // dire combien de fois le widget a déclenché une navigation, et avec quoi.
  (next) => {
    globalThis.__urlWrites = (globalThis.__urlWrites || []).concat(String(next));
  },
];
`;

globalThis.React = (await import('react')).default;
const React = globalThis.React;

const built = await Bun.build({
  // Absolu : écrit en relatif (`./src/index.js`), le test ne passait que lancé depuis `js/` et
  // échouait en `ModuleNotFound` lancé depuis la racine — ce que la racine `package.json` fait.
  entrypoints: [new URL('../src/index.js', import.meta.url).pathname],
  target: 'browser',
  format: 'esm',
  write: false,
  external: ['react', 'react-dom', 'react-dom/client'],
  plugins: [
    {
      name: 'externals-en-stubs',
      setup(b) {
        for (const spec of ['^@chakra-ui\\/react$', '^react-router-dom$']) {
          b.onResolve({ filter: new RegExp(spec) }, (args) => ({ path: args.path, namespace: 'stub' }));
        }
        b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({
          contents: args.path === '@chakra-ui/react' ? CHAKRA_STUB : ROUTER_STUB,
          loader: 'js',
        }));
      },
    },
  ],
});
if (!built.success) {
  console.error(built.logs);
  process.exit(1);
}
// Le bundle est écrit **dans js/test** pour que son `import 'react'` résolve notre
// node_modules (du /tmp, il ne trouverait rien), puis supprimé. Nom unique par processus : deux
// lancements simultanés (pré-commit déclenché sur trois fichiers, deux sessions en parallèle)
// se marchaient dessus — constaté en `ENOENT … .render-test-bundle.mjs` sur l'`unlinkSync`
// d'un fichier déjà parti chez l'autre.
const bundlePath = new URL(`./.render-test-bundle-${process.pid}.mjs`, import.meta.url);
writeFileSync(bundlePath, await built.outputs[0].text());
let Widget;
let exported = [];
try {
  const mod = await import(bundlePath.pathname);
  exported = Object.keys(mod);
  Widget = mod.default ?? globalThis.AirflowPlugin;
} finally {
  unlinkSync(bundlePath);
}
// Un bundle creux doit crier **ici** : muet, il se lisait plus bas « 0 barre rendue », un faux
// diagnostic de rendu pour ce qui est un problème de build.
assert.equal(typeof Widget, 'function', `le bundle n'exporte aucun composant (exports: ${exported})`);

const { createRoot } = await import('react-dom/client');

/* ------------------------------- jeu de données ------------------------------- */

const DAY = '2026-11-10';
const DAY_START = Date.parse(`${DAY}T00:00:00`);
const RUN_COUNT = 1126;
const STEP_S = 44.8; // un run toutes les ~45 s -> ~14 h d'activité

const runs = [];
for (let i = 0; i < RUN_COUNT; i += 1) {
  const start = DAY_START + Math.round((9 * 3600 + i * STEP_S) * 1000); // 09:00 -> ~23:00
  const state = i % 17 === 0 ? 'failed' : i % 40 === 3 ? 'running' : 'success';
  // Deux modes de déclenchement melanges : c'est ce qui fait apparaitre le recap
  // « ⏰ programmé ×N · ▶️ à la main ×M » d'un bucket, et ce qui prouve que le champ `run_type`
  // de l'API est bien ce que lit l'infobulle (et non le seul préfixe du run_id).
  const run_type = i % 40 === 5 ? 'asset_triggered' : 'manual';
  runs.push({
    dag_id: 'ALIVE',
    // run_id unique (contrainte Airflow (dag_id, run_id)) : un doublon ferait une clé
    // React dupliquée — et le filet à avertissements plus bas la dénoncerait.
    run_id: `${run_type}__2026-11-10T${String(i).padStart(5, '0')}+00:00`,
    run_type,
    state,
    start: new Date(start).toISOString(),
    end: state === 'running' ? null : new Date(start + 45_000).toISOString(),
    logical_date: new Date(start).toISOString(),
    tags: ['spark'],
  });
}
runs.push({
  dag_id: 'spark_nightly',
  run_id: 'scheduled__2026-11-10T02:00:00+00:00',
  run_type: 'scheduled',
  state: 'success',
  start: new Date(DAY_START + 2 * 3600_000).toISOString(),
  end: new Date(DAY_START + 2 * 3600_000 + 900_000).toISOString(),
  logical_date: new Date(DAY_START + 2 * 3600_000).toISOString(),
  tags: ['spark'],
});
const FAILED = runs.filter((r) => r.state === 'failed').length;

/* Un seul endpoint pour tout le widget : c'est l'URL qui porte la borne de journée, plus de
   réglage d'instance à aller chercher (`/api/config` a été retiré du paquet). */
globalThis.fetch = async () => ({
  ok: true,
  status: 200,
  json: async () => ({ date: DAY, window: {}, count: runs.length, runs }),
});

/* ------------------------------- filet à avertissements ------------------------------- */

const complaints = [];
const realError = console.error;
console.error = (...args) => {
  const text = args.map(String).join(' ');
  if (/ReactDOMTestUtils|not wrapped in act/.test(text)) return; // artéfact du harnais
  complaints.push(text);
};

/* ------------------------------- outillage ------------------------------- */

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const roots = [];

// Attendre un **délai fixe** pour laisser le temps à React de peindre est une erreur : le premier
// montage des 1127 runs du jeu de données dépassait les 80 ms du harnais dès que la machine était
// occupée, et le test rougissait en « 0 !== 1127 » sans que le widget ait le moindre défaut
// (mesuré le 21/11 : 0 barre à 80 ms, 1127 deux secondes plus tard — et vert dès qu'un
// `console.error` s'intercalait, ce qui avait fait croire à un problème d'ordre d'assertions).
// `settle()` remplace ces chronomètres : on laisse le DOM **se taire** `quiet` fois de suite.
// Contrepartie assumée : une assertion **négative** (« rien ne doit se passer ») n'a rien à
// attendre du silence — ces sites-là gardent un `tick()` commenté comme tel.
// Le plafond est large à dessein : échouer parce que la machine est lente serait un faux
// positif du même genre que le tick(80) d'avant. Il ne sert qu'à finir en erreur plutôt
// qu'à boucler si le DOM ne se calme jamais.
const settle = async ({ quiet = 3, ms = 25, budget = 15000 } = {}) => {
  const deadline = Date.now() + budget;
  let still = 0;
  let last = win.document.body.innerHTML;
  while (still < quiet) {
    if (Date.now() > deadline) {
      throw new Error(`le DOM ne se stabilise pas en ${budget} ms : rendu inachevé ou re-render en boucle`);
    }
    await tick(ms);
    const now = win.document.body.innerHTML;
    still = now === last ? still + 1 : 0;
    last = now;
  }
};

// `settle()` ne voit que ce qui a **déjà** changé. Ce qui part derrière une minuterie — le
// tooltip, avec TIP_DELAY_MS = 100 — tombe justement dans ce silence : ces sites-là attendent la
// condition elle-même, et l'assertion garde le dernier mot sur la valeur.
const until = async (predicate, quoi, { budget = 8000, every = 20 } = {}) => {
  const deadline = Date.now() + budget;
  while (!predicate()) {
    if (Date.now() + every > deadline) throw new Error(`toujours pas ${quoi} au bout de ${budget} ms`);
    await tick(every);
  }
};

// Les gardes « aucune écriture d'URL » comparent un TABLEAU, pas le DOM : le silence du DOM ne
// leur dit rien, et les gestes des sections précédentes peuvent avoir une écriture en vol — vider
// le tableau a cet instant imputerait au montage une écriture légitime d'ailleurs (constate sous
// charge : `date=2026-11-10&tag=spark`, trace d'un ✕ de puce clique trois sections plus tot).
const urlWritesQuiet = async ({ quiet = 4, every = 25, budget = 8000 } = {}) => {
  const deadline = Date.now() + budget;
  let still = 0;
  let last = globalThis.__urlWrites.length;
  while (still < quiet) {
    if (Date.now() > deadline) throw new Error(`les écritures d'URL ne se calment pas en ${budget} ms`);
    await tick(every);
    const now = globalThis.__urlWrites.length;
    still = now === last ? still + 1 : 0;
    last = now;
  }
};

/* Les fixtures de ce fichier sont bâties sur la journée calendaire (des runs de 09:00 à 23:00 du
   10 nov.) : sans borne épinglée, chacune de ces pages serait la fenêtre **par défaut** à 19 h et la
   moitié de l'activité tomberait hors page. `mount` épingle donc « Minuit » sauf demande contraire
   (`{dayEnd: ''}`), et la section 7 couvre la borne par défaut, elle. */
const mount = async (search, { dayEnd = '24' } = {}) => {
  const query = new URLSearchParams(search);
  if (dayEnd && !query.has('dayend')) query.set('dayend', dayEnd);
  win.location.search = `?${query}`;
  const container = win.document.createElement('div');
  win.document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  root.render(React.createElement(Widget));
  await settle(); // fetch stubbé + effets
  // Le jeu de données n'est jamais vide : zéro barre après le silence du DOM = montage raté, et ce
  // message vaut mieux que trente assertions en cascade sur un contenant vide.
  assert.ok(bars(container).length > 0, `aucune barre rendue pour ${search} : le mock de fetch est-il atteint ?`);
  return container;
};

const bars = (c) => c.querySelectorAll('[data-gk]');
// Noms des DAGs dans l'ordre des lignes : les liens de nom portent `data-nav` et un href sans
// `/runs/` (ceux des barres pointent sur la grille d'un run).
const rowNames = (c) =>
  [...c.querySelectorAll('a[data-nav][href^="/dags/"]:not([href*="/runs"])')].map((a) =>
    decodeURIComponent(a.getAttribute('href').slice('/dags/'.length))
  );
// Le résumé de la ligne du haut (runs + runs fusionnés), à droite des onglets.
const summaryNode = (c) => c.querySelector('[data-gk-ui="summary"]');
const links = (c) => c.querySelectorAll('a');
// `data-gk` est la clé des **barres** (tooltip délégué + tests de rendu) : les éléments
// d'interface du ruban portent donc `data-gk-ui`, pour ne pas être confondus avec elles.
// Correspondance **exacte**, sauf pour les onglets (`tab-filters` / `tab-view`) où le
// code passé sert de préfixe — sinon `panel-filters` correspondrait aussi à `panel-`.
const UI = (code) => (code.endsWith('-') ? `[data-gk-ui^="${code}"]` : `[data-gk-ui="${code}"]`);
const uiNodes = (root, code) => [...root.querySelectorAll(UI(code))];
const uiNode = (root, code) => root.querySelector(UI(code));
// Le ruban masque (il ne démonte pas) avec `hidden` (display:none côté navigateur) et
// pose `data-visible="yes|no"`, relisible ici : happy-dom ne rend pas l'attribut booléen
// `hidden` reçu en prop React. Les attributs data-* passant en camelCase dans le dataset
// HTML, les deux écritures sont acceptées.
const attr = (el, name) =>
  el ? el.getAttribute(name) ?? el.getAttribute(name.replace(/-(\w)/g, (_, c) => c.toUpperCase())) : null;
const hidden = (el) => !el || attr(el, 'data-visible') === 'no';
// État coché relu depuis le DOM (même raison que data-hidden ; aria-pressed reste posé
// pour l'accessibilité réelle).
// État coché : lu sur data-state (le stub happy-dom ne rend pas les booléens ARIA).
const pressed = (root, name) => uiNode(root, `state-${name}`).getAttribute('data-state') === 'on';
const byText = (nodes, re) =>
  nodes.find((n) => re.test(n.textContent || '') || re.test(n.getAttribute('data-gk-ui') || ''));
const click = (el, init = {}) =>
  el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, button: 0, ...init }));
const hover = (el) => el.dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true }));

/* ------------------------------- 1. agrégation ------------------------------- */

const off = await mount('?date=2026-11-10&bin=off');
assert.equal(bars(off).length, runs.length, 'bin=off : une barre par run, comportement historique');
// Liens = 1 par DAG (le nom) + 1 **par barre cliquable**, et avec bin=off chaque run est
// une barre => tout le monde est cliquable (run unique). Les échecs ne sont plus un cas
// particulier : c'est `count === 1` qui ouvre le lien.
// Liens = 1 par DAG (le nom) + 1 **par barre cliquable** + les libellés de tag cliquables — ici un
// seul : l'en-tête du groupe « spark » (les badges de ligne masquent le tag déjà porté par cet
// en-tête). Avec bin=off chaque run est une barre unique, donc tout le monde est cliquable.
assert.equal(
  links(off).length,
  3 + runs.length,
  `liens = noms de DAG + runs uniques + badge de tag de l'en-tête (${runs.length} runs attendus)`
);

const five = await mount('?date=2026-11-10&bin=5m');
// 1126 runs * 44,8 s depuis 09:00 = 14 h pile -> 169 tranches de 5 min + la barre du DAG calme.
assert.equal(bars(five).length, 170, 'buckets 5 min : une barre par tranche occupée');

const auto = await mount('?date=2026-11-10');
assert.ok(bars(auto).length <= 40, `agrégation auto inefficace : ${bars(auto).length} barres`);
assert.ok(
  bars(auto).length * 10 < bars(off).length,
  'l’agrégation doit diviser le nombre de barres par au moins 10'
);
// La ligne du haut ne garde que ce que l'axe du Gantt ne dit pas : le nombre de RUNS
// (pas de buckets) et ce que l'agrégation en a fusionnés. Fenêtre et granularité
// effective se lisent dans l'infobulle, pas dans la ligne (elles sont sur l'axe).
assert.match(auto.textContent, /· \d+ fusionnés/, 'le nombre de runs fusionnés doit être visible');
assert.match(
  attr(summaryNode(auto), 'title'),
  /tranche de \d+ min/,
  'la granularité effective doit rester accessible (infobulle)'
);
assert.match(
  attr(summaryNode(auto), 'title'),
  // Format d'heure local (12 h + AM/PM sur cette instance) : bornes + durée + mode, pas le masque.
  /→.*\(\d+h.*m?, (journée complète|fenêtre ajustée aux runs filtrés)\)/,
  'la fenêtre affichée doit rester accessible (infobulle)'
);
assert.match(auto.textContent, /1126/, 'le badge de la ligne doit compter des RUNS, pas des buckets');
assert.equal(globalThis.__tooltipRoots || 0, 0, 'des Chakra.TooltipRoot ont été instanciés par barre');

// Tri par défaut = « 1er run » **croissant** : le DAG qui démarre le plus tôt de la journée est
// la première ligne (spark_nightly à 02:00 avant ALIVE à 09:00). Écrit décroissant, il triait
// dans le même ordre que « Dernier run » et le sélecteur de tri semblait mort.
assert.deepEqual(
  rowNames(auto),
  ['spark_nightly', 'ALIVE'],
  `le 1er run le plus tôt doit être en haut, obtenu ${rowNames(auto)}`
);
// Chiffres releves **ici** : la section 6 demonte les vues precedentes pour que ses gardes d'URL
// ne soient plus troublees par leurs ecritures en vol, et leurs conteneurs sont vides ensuite.
const measured = { off: 0, five: 0, auto: 0 };
measured.off = bars(off).length;
measured.five = bars(five).length;
measured.auto = bars(auto).length;

const byLast = await mount('?date=2026-11-10&sort=last');
assert.deepEqual(
  rowNames(byLast),
  ['ALIVE', 'spark_nightly'],
  '« Dernier run » garde son sens décroissant : les deux critères sont donc bien différents'
);

/* ------------------------------- 2. tooltip unique, contenu structuré ------------------------------- */

hover(bars(auto)[3]);
await until(() => auto.querySelectorAll('[data-tip]').length > 0, 'le tooltip partagé')
const tips = auto.querySelectorAll('[data-tip]');
assert.equal(tips.length, 1, `un seul tooltip partagé, obtenu ${tips.length}`);
// Le nom du DAG est un élément **propre**, plus un morceau d'une chaîne plate : c'est ce qui permet de
// le rendre en gras. Le stub Chakra ne propagate pas les props de style, donc ce test vérifie la
// **structure** (le marqueur `data-tip-title`) ; `tipText.test.mjs` vérifie ce que le titre contient.
const tipTitle = tips[0].querySelector('[data-tip-title]');
assert.ok(tipTitle, 'le titre du tooltip doit être son propre élément pour pouvoir être en gras');
assert.equal(tipTitle.textContent, 'ALIVE', 'titre = nom du DAG');
const tipText = tips[0].textContent;
assert.match(tipText, /\d+ runs/, 'le compteur de runs fusionnés reste');
assert.match(tipText, /success \d+ .*failed \d+|failed \d+/, 'répartition par état absente');
assert.match(tipText, /⏱️ \d+ (s|min|h)/, 'durée précédée de ⏱️ et dans une seule unité attendue');
// L'unité n'est pas épinglée ici : le jeu de données contient des runs `running` qui n'ont pas de
// fin, donc étirés jusqu'à l'heure réelle de l'exécution — la durée de ce bucket-là dépend de
// l'horloge du poste. `tipText.test.mjs` épingle « ⏱️ 41 min » et ses cas bornes, sans horloge.
assert.match(tipText, /⏰|▶️|🤖/, 'le mode de déclenchement doit être résumé');
// Ce qui ne doit **plus** se dire : l'identifiant du run (la barre reste le lien vers sa grille) et la
// liste des runs fusionnés.
assert.doesNotMatch(tipText, /__2026-/, `le run_id est revenu dans la bulle : ${tipText.slice(0, 80)}`);
assert.doesNotMatch(tipText, /autres/, 'la liste tronquée de runs ne revient pas');

// Survol d'une barre de l'autre vue : toujours un seul tooltip, dans ce contenant.
hover(bars(off)[0]);
await until(() => off.querySelectorAll('[data-tip]').length > 0, 'le tooltip suit le survol de l’autre vue')
assert.equal(off.querySelectorAll('[data-tip]').length, 1, 'toujours un seul tooltip par vue');

/* ------------------------------- 2bis. grille verticale et tags cliquables ------------------------------- */

/* Le corps du Gantt ne porte **que** les crans de 4 h calés sur minuit local. Les graduations de l'axe
   y ont été essayées et le verdict de l'utilisateur est tombé : « trop de traits » — une journée à 24 h
   en ajoute une douzaine, et plus aucun ne se lit comme un repère.

   Corollaire à protéger : le dédoublonnage de l'axe (un cran sauté quand il retombe sur une graduation
   étiquetée) ne s'applique **pas** au corps. En journée calendaire, les graduations tombent toutes les
   2 h sur des heures paires : répercuter ce tri viderait complètement la grille. */
const gridAuto = auto.querySelectorAll('[data-gk-grid]');
assert.equal(gridAuto.length, 6, `six traits de 4 h dans le corps, obtenu ${gridAuto.length}`);
assert.ok(
  [...gridAuto].every((el) => attr(el, 'data-gk-grid') === 'mark'),
  'la grille du corps ne dessine que les heures rondes, aucune graduation de l\'axe'
);

/* Journée à 19 h, fenêtre complète : les graduations tombent sur des heures impaires et les six crans
   de 4 h locaux (20 h la veille, 00, 04, 08, 12, 16 h) ont chacun leur trait. C'est LE point qui
   manquait à l'utilisateur (« je ne vois pas les barres verticales aux 4 h ») : avant, ces traits
   vivaient dans le seul bandeau d'échelle, haut de 30 px. */
const evening = await mount('?date=2026-11-10&zoom=0&bin=15m', { dayEnd: '19' });
assert.equal(
  evening.querySelectorAll('[data-gk-grid="mark"]').length,
  6,
  'les six crans de 4 h locaux sont dessinés dans le corps'
);

/* Un libellé de tag est un lien : clic simple = filtre local, Ctrl+clic = liste native des DAGs.

   Les événements sont dispatchés **`cancelable`** : le `click()` du harnais ne l\'est pas, et un
   `preventDefault()` posé sur un événement non annulable ne peut rien — happy-dom aurait alors suivi
   le `href` du badge, navigué, et vidé le document de tous les conteneurs montés (constaté : la
   section « ruban » ne trouvait plus une seule barre). C\'est aussi ce qui rend l\'assertion
   « le clic simple est empêché » lisible : on relit `defaultPrevented`. */
const clickTag = (el, init = {}) => {
  const event = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
  el.dispatchEvent(event);
  return event;
};
/* Ctrl+clic testé **`href` retiré et définitivement** : happy-dom n\'a pas de notion d\'« onglet » et
   suivrait le lien dans la page courante — et comme il lit l\'attribut **après** la fin de la
   propagation, le remettre juste après le dispatch ne sauvait rien (constaté : la page partait sur
   `/dags?tags=spark` et le document se vidait de tous les conteneurs montés). Ce qu\'on juge ici est
   la décision du gestionnaire (ne rien empêcher = le navigateur garde la main) ; que le badge pointe
   sur la liste native est vérifié séparément sur l\'attribut, avant ce retrait. */
const ctrlClickTag = (el) => {
  el.removeAttribute('href');
  return clickTag(el, { ctrlKey: true });
};

const tagLink = auto.querySelector('a[data-gk-tag]');
assert.ok(tagLink, 'les libellés de tag doivent être cliquables');
assert.equal(tagLink.getAttribute('href'), '/dags?tags=spark', 'Ctrl+clic : la liste native du tag');

// Clic simple : on filtre sans naviguer, et l\'en-tête de groupe sous le badge ne se replie pas.
globalThis.__navigated = [];
globalThis.__urlWrites = [];
assert.equal(clickTag(tagLink).defaultPrevented, true, 'clic simple : la navigation est annulée');
await settle();
assert.equal(globalThis.__navigated.length, 0, 'un clic sur un tag ne doit pas naviguer');
assert.equal(attr(uiNode(auto, 'chip-tag'), 'data-visible'), 'yes', 'la puce du filtre tag apparaît');
assert.equal(rowNames(auto).length, 2, "cliquer le tag de l'en-tête ne replie pas le groupe");
assert.ok(
  globalThis.__urlWrites.some((w) => w.includes('tag=spark')),
  'le filtre porté par un clic est partageable dans l\'URL'
);

// Re-clic sur le tag actif : le filtre se retire (sinon il faudrait remonter au ruban pour s\'en
// défaire).
clickTag(auto.querySelector('a[data-gk-tag]'));
await settle();
assert.equal(attr(uiNode(auto, 'chip-tag'), 'data-visible'), 'no', 'le second clic retire le filtre');

// Ctrl+clic : rien n\'est empêché (le navigateur ouvre la liste) et **rien** n\'arrive dans la vue.
// Assertion négative : `tick` couvre le TIP_DELAY et un tour de boucle React, `settle()` n\'a rien à
// attendre du silence.
assert.equal(ctrlClickTag(auto.querySelector('a[data-gk-tag]')).defaultPrevented, false,
  'Ctrl+clic : le gestionnaire laisse la main au navigateur');
await tick(150);
assert.equal(attr(uiNode(auto, 'chip-tag'), 'data-visible'), 'no', 'Ctrl+clic ne filtre pas la vue');
// Filet : aucune des quatre interactions ci-dessus n\'a quitté la page du Gantt — les conteneurs
// montés par la suite partent du même document.
assert.match(win.location.href, /dag-gantt/, `le test a navigué hors du Gantt : ${win.location.href}`);
assert.ok(bars(auto).length > 0, 'la vue du haut a survécu aux clics de tag');

/* ------------------------------- 3. liens et navigation déléguée ------------------------------- */

// Avec bin=off, **tout** est cliquable (un run par barre) : le lien d'un run reste sa grille.
globalThis.__navigated = [];
// Ancré sur ALIVE et non sur la 1re barre du DOM : l'ordre des lignes est un fait d'un autre
// test, ce qu'on vérifie ici est qu'un run isolé est un lien vers sa grille.
const soloBar = off.querySelector('a[data-gk][href^="/dags/ALIVE/runs/"]');
assert.ok(soloBar, 'un run isolé doit être un lien');
click(soloBar);
await settle();
assert.equal(globalThis.__navigated.length, 1, 'le clic na pas été intercepté par le délégataire');
assert.match(globalThis.__navigated[0], /^\/dags\/ALIVE\/runs\/manual__/, 'lien de run attendu');

globalThis.__navigated = [];
click(off.querySelector('a[href="/dags/ALIVE"]'));
await settle();
assert.deepEqual(globalThis.__navigated, ['/dags/ALIVE'], 'le nom du DAG mène à sa page');

// En buckets : une barre saine et multiple ne doit **pas** être un lien (vue, pas lanceur).
globalThis.__navigated = [];
const healthyBar = [...five.querySelectorAll('[data-gk]')].find((b) => b.tagName !== 'A');
assert.ok(healthyBar, 'au moins un bucket multiple et sain ne doit pas être un lien');
click(healthyBar);
// Assertion **négative** : `settle()` n'a rien à attendre du silence ici. Un délai couvre le
// TIP_DELAY (100 ms) et un tour de boucle React : de quoi voir partir une navigation indue.
await tick(150);
assert.equal(globalThis.__navigated.length, 0, 'un bucket sain ne navigue pas : vue, pas lanceur');

globalThis.__navigated = [];
const bucketLink = [...five.querySelectorAll('a[data-gk]')].find((a) => a.getAttribute('href').includes('?'));
assert.ok(bucketLink, 'un bucket doit être un lien des qu il porte un echec ou un run unique');
const url = new URL(`http://h${bucketLink.getAttribute('href')}`);
assert.equal(url.pathname, '/dags/ALIVE/runs', 'un bucket mène à la liste des runs du DAG');
// Le filtre porte sur **la journée de la page**, plus sur la tranche ni sur un état.
const HOUR = 3600_000;
assert.equal(url.searchParams.get('run_after_gte'), new Date(DAY_START - HOUR).toISOString(), 'borne basse = minuit du jour');
assert.equal(url.searchParams.get('run_after_lte'), new Date(DAY_START + 24 * HOUR + HOUR).toISOString(), 'borne haute = minuit du lendemain');
assert.equal(url.searchParams.get('state'), null, 'plus aucun filtre d état dans le lien');
// Toutes les barres **agrégées** du DAG partagent la même URL : une journée, un lien
// (les barres d'un seul run pointent sur leur grille, et le DAG calme n'a qu'un run).
const dayHrefs = new Set(
  [...five.querySelectorAll('a[data-gk]')]
    .map((a) => a.getAttribute('href'))
    .filter((h) => h.includes('?'))
);
assert.equal(dayHrefs.size, 1, `une seule URL de journée, obtenues : ${[...dayHrefs].join(' | ')}`);

globalThis.__navigated = [];
click(bucketLink, { ctrlKey: true, button: 1 });
// Même raison que ci-dessus : négative, donc chronométrée.
await tick(150);
assert.equal(globalThis.__navigated.length, 0, 'clic molette / nouvel onglet laissé au navigateur');

/* ------------------- 5. ruban : onglets, panneaux, puces, filtres ------------------- */

// Ouvert par défaut sur l'onglet Filtres ; le panneau Affichage est présent mais masqué
// (`hidden`) — le ruban ne démonte rien, il masque.
const ribbonView = await mount('?date=2026-11-10');
assert.ok(!hidden(uiNode(ribbonView, 'panel-filters')), "le ruban s'ouvre sur l'onglet Filtres");
assert.ok(hidden(uiNode(ribbonView, 'panel-view')), "l'onglet Affichage est masqué au départ");
const tabs = uiNodes(ribbonView, 'tab-');
assert.equal(tabs.length, 2, 'deux onglets de contrôles');
assert.equal(byText(tabs, /tab-filters/).getAttribute('aria-expanded'), 'true', 'onglet actif marqué comme tel');

// Onglet actif + aucun filtre -> re-cliquer replie (les deux panneaux masqués).
click(byText(tabs, /tab-filters/));
await settle();
assert.ok(hidden(uiNode(ribbonView, 'panel-filters')), "cliquer l'onglet actif replie le panneau");
assert.ok(hidden(uiNode(ribbonView, 'panel-view')), 'le panneau Affichage reste masqué');
assert.equal(bars(ribbonView).length, bars(auto).length, 'replier le ruban ne change pas la vue');
click(byText(tabs, /tab-view/));
await settle();
assert.ok(!hidden(uiNode(ribbonView, 'panel-view')), "un onglet masqué s'ouvre au clic");
assert.ok(hidden(uiNode(ribbonView, 'panel-filters')), 'un seul panneau visible à la fois');
const viewPanel = uiNode(ribbonView, 'panel-view').textContent;
for (const needle of ['Ordre des lignes', 'Agrégation', 'Zoom auto', 'Groupes', 'Rafraîchir']) {
  assert.ok(viewPanel.includes(needle), `« ${needle} » attendu dans l'onglet Affichage`);
}
assert.ok(uiNode(ribbonView, 'refresh'), 'le bouton Rafraîchir vit dans l\'onglet Affichage');
assert.equal(uiNodes(ribbonView, 'chip-').filter((c) => !hidden(c)).length, 0, 'aucune puce visible sans filtre actif');

// Puces des filtres actifs (masquées plutôt que démontées), retirables par ✕.
const tagged = await mount('?date=2026-11-10&tag=spark&state=failed');
const chipNodes = (root) => uiNodes(root, 'chip-').filter((c) => !hidden(c));
assert.deepEqual(
  chipNodes(tagged).map((c) => c.getAttribute('data-gk-ui')),
  ['chip-tag', 'chip-state'],
  'une puce par filtre actif (tag, états)'
);
assert.ok(chipNodes(tagged).some((c) => /spark/.test(c.textContent)), 'la puce porte la valeur du filtre');
// L'état arrivé par l'URL est coché (à vérifier **avant** de retirer la puce plus bas).
assert.ok(pressed(tagged, 'failed'), '?state=failed arrive coché');
click(uiNode(tagged, 'chip-state'));
await settle();
assert.deepEqual(chipNodes(tagged).map((c) => c.getAttribute('data-gk-ui')), ['chip-tag'], "le ✕ retire le filtre d'état");
assert.ok(hidden(uiNode(tagged, 'chip-state')), 'la puce retirée reste dans le DOM, masquée');
assert.ok(chipNodes(tagged).some((c) => /spark/.test(c.textContent)), 'les autres filtres restent actifs');

/* Cases d'état de l'onglet Filtres : **le même `stateFilter`** que la légende cliquable
   du bas. Vue fraîche : l'URL porte failed, et le ruban est ouvert sur Filtres. */
const boxes = await mount('?date=2026-11-10&state=failed');
const boxesOf = (root) =>
  uiNodes(root, 'state-').filter((b) => /^state-(queued|running|success|failed)$/.test(b.getAttribute('data-gk-ui')));
assert.deepEqual(
  boxesOf(boxes).map((b) => b.getAttribute('data-gk-ui')),
  ['state-running', 'state-success', 'state-failed'],
  'une case par état présent dans la journée ou sélectionné'
);
assert.equal(uiNode(boxes, 'state-queued'), null, 'un état sans run et non sélectionné na pas de case');
assert.ok(pressed(boxes, 'failed'), "l'état venu de l'URL est coché");
click(uiNode(boxes, 'state-success'));
await settle();
assert.ok(pressed(boxes, 'success'), 'la case se coche au clic');
assert.ok(
  chipNodes(boxes).some((c) => /success/.test(c.textContent) && /failed/.test(c.textContent)),
  'la puce cumule les deux états'
);
click(uiNode(boxes, 'state-failed'));
await settle();
assert.ok(!pressed(boxes, 'failed'), 're-cliquer décoche (retrait par la case)');
assert.ok(
  chipNodes(boxes).every((c) => !/failed/.test(c.textContent)),
  'la puce suit le retrait'
);
// La légende du bas reste présente et pilotable : un seul état partagé entre les deux UI.
const legendLabels = [...boxes.querySelectorAll('button')].filter(
  (b) => !uiNode(boxes, 'panel-filters').contains(b) && /^\s*(✓\s*)?\w+\s*$/.test(b.textContent || '')
);
assert.ok(
  legendLabels.some((b) => /running|success/.test(b.textContent || '')),
  'la légende du bas garde ses pastilles cliquables'
);

/* Replier le panneau avec des filtres actifs est **voulu** : c'est la place rendue au Gantt
   qui compte, et rien n'est perdu — les puces restent visibles et chacune se retire par
   son ✕, sans jamais rouvrir le panneau.
   L'état du ruban (onglet, ouvert/replié) survivant désormais aux remontages — il vit hors du
   composant, voir `hooks/useRibbon.js` — une « vue fraîche » ne remet plus l'interface à zéro.
   On l'amène donc **explicitement** où on veut tester, au lieu de le supposer. */
const folded = await mount('?date=2026-11-10&state=failed');
assert.ok(bars(folded).length < bars(auto).length, 'la vue est bien filtrée sur failed');
assert.equal(chipNodes(folded).length, 1, 'une puce « états » visible');
const filtersTab = byText(uiNodes(folded, 'tab-'), /tab-filters/);
if (hidden(uiNode(folded, 'panel-filters'))) click(filtersTab); // → ouvert sur Filtres, dans tous les cas
await settle();
assert.ok(!hidden(uiNode(folded, 'panel-filters')), 'point de départ : Filtres ouvert');
click(filtersTab); // onglet actif -> repli
await settle();
assert.ok(hidden(uiNode(folded, 'panel-filters')), 'le panneau se replie même avec des filtres actifs');
assert.equal(chipNodes(folded).length, 1, 'la puce survit au repli : la vue reste explicable');
const barsFolded = bars(folded).length;
click(uiNode(folded, 'chip-state')); // retirer le filtre SANS ouvrir le panneau
await settle();
assert.equal(chipNodes(folded).length, 0, 'la puce se retire ruban replié');
assert.ok(bars(folded).length > barsFolded, 'le retrait du filtre change bien la vue');
click(byText(uiNodes(folded, 'tab-'), /tab-filters/));
await settle();
assert.ok(!hidden(uiNode(folded, 'panel-filters')), 'le rouvrir reste un clic');

/* Puce d'état de la fenêtre : l'étendue affichée en deux caractères, le mode, et un clic
   qui bascule zoom auto / 24 h. Elle ne **duplique** pas le bouton de l'onglet Affichage :
   elle pilote le même état `zoomAuto` — vérifié dans les deux sens. Elle reste accessible
   ruban replié, contrairement au bouton. */
const zoom = await mount('?date=2026-11-10&zoom=day');
const zoomChip = () => uiNode(zoom, 'window-chip');
assert.match(zoomChip().textContent, /\d+ h/, 'la puce porte l\'étendue de la fenêtre');
assert.ok(zoomChip().textContent.includes('🕐'), 'journée complète = horloge');
assert.ok(attr(zoomChip(), 'title').includes('Journée complète'), 'le mode annoncé vient bien de ?zoom=day');
click(zoomChip());
await settle();
assert.ok(zoomChip().textContent.includes('🔍'), 'un clic passe en zoom auto');
assert.match(uiNode(zoom, 'panel-view').textContent, /Zoom auto/, 'le bouton de langlet Affichage a suivi la puce');
assert.ok(attr(zoomChip(), 'title').includes('Cliquer pour afficher les 24 h'), "l'infobulle annonce la bascule inverse");
click(zoomChip());
await settle();
assert.ok(zoomChip().textContent.includes('🕐'), 'second clic : retour à la journée complète');
assert.match(uiNode(zoom, 'panel-view').textContent, /Journée complète/, 'et le bouton de langlet suit aussi');
// Repliée, la puce reste le seul moyen d'agir sur la fenêtre : elle doit continuer à répondre.
click(byText(uiNodes(zoom, 'tab-'), /tab-view/));
await settle();
click(byText(uiNodes(zoom, 'tab-'), /tab-view/));
await settle();
assert.ok(hidden(uiNode(zoom, 'panel-view')), 'panneau replié');
click(zoomChip());
await settle();
assert.ok(zoomChip().textContent.includes('🔍'), 'la bascule fonctionne aussi ruban replié');

/* Les étapes sont un réglage de **regroupement**, pas un filtre : elles vivent dans
   l'onglet Affichage, ne produisent pas de puce retirables, et survivent à la
   réinitialisation des filtres (mais voyagent toujours dans l'URL, `?stages=`). */
click(byText(uiNodes(ribbonView, 'tab-'), /tab-filters/));
await settle();
assert.ok(!uiNode(ribbonView, 'panel-filters').textContent.includes('grupes'), 'plus de champ Étapes dans langlet Filtres');
click(byText(uiNodes(ribbonView, 'tab-'), /tab-view/));
await settle();
assert.ok(uiNode(ribbonView, 'panel-view').textContent.includes('Ordre des groupes'), 'Étapes rangé dans langlet Affichage');

const dirty = await mount('?date=2026-11-10&tag=spark&state=failed&q=alive&stages=collecte');
assert.deepEqual(
  chipNodes(dirty).map((c) => c.getAttribute('data-gk-ui')),
  ['chip-q', 'chip-tag', 'chip-state'],
  'trois puces : les étapes ne sont pas un filtre'
);
click(byText(uiNodes(dirty, 'tab-'), /tab-filters/));
await settle();
const reset = [...dirty.querySelectorAll('button')].find((b) => /Réinitialiser les filtres/.test(b.textContent || ''));
assert.ok(reset && !reset.disabled, "réinitialisation active dès qu'un filtre est actif");
click(reset);
await settle();
assert.equal(chipNodes(dirty).length, 0, 'plus aucune puce visible après réinitialisation');
assert.match(dirty.textContent, /2026-11-10/, 'la date survit à la réinitialisation des filtres');
click(byText(uiNodes(dirty, 'tab-'), /tab-view/));
await settle();
assert.ok(
  uiNode(dirty, 'panel-view').querySelector('[data-gk-ui="stages-input"]').value === 'collecte',
  'le réglage des groupes survit, lui aussi, à la réinitialisation'
);
const resetAgain = [...dirty.querySelectorAll('button')].find((b) => /Réinitialiser les filtres/.test(b.textContent || ''));
assert.ok(resetAgain.disabled, "réinitialisation désactivée quand aucun filtre n'est actif");

/* ----------------- 6. l'hôte peut remonter le widget, l'interface tient ----------------- */

// Mesuré dans le navigateur (12/11, sonde MutationObserver en console) : `ctrl+R` → onglet
// Affichage → un clic → l'UI d'Airflow **recrée notre composant**, le nœud du ruban est
// remplacé. Deux choses ne doivent plus s'ensuivre : un panneau refermé « tout seul », et une
// navigation offerte à l'hôte par une écriture d'URL inutile au montage.
// Hygiene du harnais : les vues des sections precedentes sont toujours montees, donc toujours
// susceptibles d'ecrire dans l'URL. On demonte tout ce qui vit encore **avant** de vider — sans
// ça, un ✕ de puce clique trois sections plus tot se retrouve impute au montage (constate sous
// charge : `date=2026-11-10&tag=spark` dans le tableau pourtant vide a l'instant du montage).
for (const root of roots.splice(0)) root.unmount();
await urlWritesQuiet();
globalThis.__urlWrites = [];
const hostile = await mount('?date=2026-11-10&bin=auto', { dayEnd: '' }); // `bin=auto` est redondant : à laisser tel quel
await urlWritesQuiet();
assert.deepEqual(
  globalThis.__urlWrites,
  [],
  'aucune écriture d\'URL au montage : pas de navigation offerte à l\'hôte pour rien'
);

// L'état du ruban survivant aux remontages, on l'amène **explicitement** sur Affichage plutôt
// que de le supposer (un clic sur l'onglet actif replie, c'est son rôle).
const viewTab = uiNode(hostile, 'tab-view');
if (hidden(uiNode(hostile, 'panel-view'))) click(viewTab);
await settle();
assert.equal(hidden(uiNode(hostile, 'panel-view')), false, 'point de départ : Affichage ouvert');

// L'hôte fait son remontage : démontage, puis nouveau rendu dans un autre conteneur — le
// scénario que ce fichier ne jouait pas (il ne démontait qu'à la fin, et jamais ne remontait).
roots[roots.length - 1].unmount();
const again = await mount('?date=2026-11-10&bin=auto', { dayEnd: '' });
assert.equal(hidden(uiNode(again, 'panel-view')), false, 'le panneau choisi survit au remontage de l\'hôte');
assert.equal(hidden(uiNode(again, 'panel-filters')), true, 'et l\'autre reste replié : rien n\'a été réinitialisé');
await urlWritesQuiet(); // meme raison : laisser arriver ce qui devait arriver, puis conclure
assert.deepEqual(globalThis.__urlWrites, [], 'un remontage ne déclenche toujours aucune écriture d\'URL');

// Le premier vrai geste, lui, écrit bien — et ne charrie que des clés de la VUE. La borne à 19 h
// (le défaut ici) n'y figure pas : un réglage par défaut n'a rien à écrire, même une fois la vue salie.
click(uiNode(again, 'window-chip'));
await until(() => globalThis.__urlWrites.length > 0, 'l\'écriture d\'URL provoquée par le geste')
assert.deepEqual(
  globalThis.__urlWrites,
  ['date=2026-11-10&zoom=day'],
  'la première écriture vient du geste, sans état d\'interface (ni onglet, ni ouvert/replié)'
);

/* Le hic-up lui-même : un remontage ne doit plus effacer le Gantt le temps d'un aller-retour
   API. Pour que l'assertion prouve quelque chose, la réponse est volontairement **retardée** :
   sans mémoire, le composant remonté n'aurait encore rien et afficherait « Loading… » au moment
   où on le lit. Retardée ne veut pas dire chronométrée : la promesse est **suspendue** et le test
   garde la main sur son arrivée. Un `setTimeout(…, 250)` et un `settle({ budget: 200 })` jouaient
   une course de montres — perdue d'avance sur une machine saturée, où le test échouait sans que
   le widget ait tort. */
const fastFetch = globalThis.fetch;
let slowCalls = 0;
let pending = [];
const slowFetch = async (...args) => {
  slowCalls += 1;
  const result = await fastFetch(...args);
  return new Promise((resolve) => pending.push(() => resolve(result)));
};
const releaseSlow = () => pending.splice(0).forEach((resolve) => resolve());

const remembered = await mount('?date=2026-11-10&bin=auto'); // réponse rapide : la journée entre en mémoire
const shownBars = bars(remembered).length;
assert.ok(shownBars > 0, 'le Gantt était bien affiché avant le remontage');

globalThis.fetch = slowFetch;
roots[roots.length - 1].unmount();
const flashContainer = win.document.createElement('div');
win.document.body.appendChild(flashContainer);
const flashRoot = createRoot(flashContainer);
roots.push(flashRoot);
flashRoot.render(React.createElement(Widget));
await settle(); // réponse suspendue : rien ne peut arriver pendant qu'on lit
assert.equal(bars(flashContainer).length, shownBars, 'le remontage redessine depuis la mémoire : pas de page blanche');
assert.ok(!/Loading/.test(flashContainer.textContent), 'aucun « Loading… » pendant le rafraîchissement');
assert.equal(slowCalls, 1, 'la requête de rafraîchissement est quand même partie (pas de données périmées gardées)');
releaseSlow(); // on la laisse atterrir avant de passer à la suite

/* Même mémoire côté navigation de journée en journée — le ⬅️/➡️ frénétique. Une journée déjà
   vue se redessine **sans** « Loading… » ; une journée inédite affiche « Loading… », jamais la
   journée d'à côté. */
globalThis.fetch = fastFetch;
const dayBefore = await mount('?date=2026-11-09'); // rapide : 2026-11-09 entre en mémoire
const dayBeforeBars = bars(dayBefore).length;
assert.ok(dayBeforeBars > 0, 'la journée déjà vue est bien dessinée avant de rejouer les flèches');
const prevButton = dayBefore.querySelector('button[aria-label="Jour précédent"]');
const nextButton = dayBefore.querySelector('button[aria-label="Jour suivant"]');
assert.ok(prevButton && nextButton, 'les boutons de jour existent');
globalThis.fetch = slowFetch;
click(prevButton); // → 2026-11-08, jamais vue
await settle(); // la réponse de 2026-11-08 est suspendue : « Loading… » ne peut pas être un faux positif
assert.ok(/Loading/.test(dayBefore.textContent), 'journée inédite : on montre « Loading… », pas la journée précédente');
click(nextButton); // → 2026-11-09, en mémoire
await settle(); // idem : la requête de fond court, elle ne peut pas avoir répondu
assert.equal(bars(dayBefore).length, dayBeforeBars, 'journée déjà vue : elle se redessine instantanément');
assert.ok(!/Loading/.test(dayBefore.textContent), 'et sans « Loading… » pendant que la requête de fond court');
releaseSlow();
await settle(); // rien ne doit rester en vol au démontage
globalThis.fetch = fastFetch;

/* ------------------------------- 7. journée à borne décalée ------------------------------- */

/* Le contrat de bout en bout, celui qu'aucune test unitaire ne peut voir : une URL `?dayend=19`
   doit **demander** la fenêtre `[veille 19:00, jour 19:00)` en instants absolus, et la peindre. Chacun
   chez soi, `dayWindow`, le sélecteur et l'API peuvent être justes et la requête repartir quand même
   en journée UTC — le bug d'origine, invisible depuis l'extérieur. */
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  return fastFetch(url);
};
const shifted = await mount('?date=2026-11-10&dayend=19');
const shiftedRequest = new URL(`http://h${asked.find((u) => u.includes('/api/runs'))}`);
assert.equal(
  shiftedRequest.searchParams.get('start'),
  new Date(2026, 10, 9, 19).toISOString(),
  'la requête démarre à 19:00 local la veille, pas à 00:00 UTC'
);
assert.equal(
  shiftedRequest.searchParams.get('end'),
  new Date(2026, 10, 10, 19).toISOString(),
  'et s\'arrête à 19:00 local du jour choisi'
);
assert.match(shifted.textContent, /00h UTC/, 'la frontière du jour UTC se lit sur l\'axe');
assert.match(
  shifted.textContent,
  /DAG \([^)]*→[^)]*\)/,
  'l\'en-tête dit les bornes réelles de la page, pas seulement la date choisie'
);
assert.ok(
  !shifted.textContent.includes(`DAG (${DAY})`),
  'et ne se contente plus de répéter la date de l\'URL'
);

// La journée calendaire reste un réglage comme un autre : `?dayend=24` doit remettre les bornes à
// minuit et faire disparaître le libellé de bornes du titre.
asked.length = 0;
const calendar = await mount('?date=2026-11-10&dayend=24');
const calendarRequest = new URL(`http://h${asked.find((u) => u.includes('/api/runs'))}`);
assert.equal(
  calendarRequest.searchParams.get('start'),
  new Date(2026, 10, 10, 0, 0, 0, 0).toISOString(),
  'borne épinglée à 24 : la page repart de minuit local du jour choisi'
);
assert.ok(
  calendar.textContent.includes(`DAG (${DAY})`),
  'borne à minuit = le titre garde la seule date choisie, sans libellé de bornes'
);

// Réglage par défaut (aucun `dayend` dans l'URL) : la page est déjà la fenêtre à 19 h, et le titre
// doit le dire — c'est maintenant le cas de tous les liens, donc le rappel des bornes n'est plus une
// faveur rendue à qui tape `?dayend=19`. « Minuit » reste atteignable (`?dayend=24`) et le reste du
// fichier l'épingle, pour ne pas perdre la journée calendaire de la couverture.
asked.length = 0;
const plain = await mount('?date=2026-11-10', { dayEnd: '' });
const plainRequest = new URL(`http://h${asked.find((u) => u.includes('/api/runs'))}`);
assert.equal(plainRequest.searchParams.get('start'), new Date(2026, 10, 9, 19).toISOString());
assert.equal(plainRequest.searchParams.get('end'), new Date(2026, 10, 10, 19).toISOString());
assert.ok(
  !plainRequest.searchParams.has('dayend'),
  'une borne par défaut ne s\'écrit pas dans une URL qui ne la demande pas'
);
assert.match(
  plain.textContent,
  /DAG \([^)]*→[^)]*\)/,
  'défaut à 19 h = le titre rappelle les bornes, sinon « le 10 » se lirait encore « la journée du 10 »'
);
globalThis.fetch = fastFetch;

/* ------------------------------- 8. filets ------------------------------- */

// Les conteneurs sont vides depuis la section 6 : les chiffres viennent du relevé du montage.
for (const root of roots) root.unmount();
console.error = realError;
assert.deepEqual(complaints, [], `avertissements React pendant le rendu :\n${complaints.join('\n')}`);

console.log(
  `\nrender.test.mjs : assertions passées — ${measured.off} barres avec bin=off, ` +
    `${measured.five} en buckets 5 min, ${measured.auto} en auto, ` +
    `pour ${runs.length} runs et 1 seul tooltip`
);
