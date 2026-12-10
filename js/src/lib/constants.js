/**
 * Réglages du Gantt : palette, géométrie, options des sélecteurs, onglets du ruban.
 *
 * Copie **conforme** des blocs qui vivaient dans `DagGanttWidget.jsx` (seul `export` a été
 * ajouté) : les couleurs sont des tokens du thème de l'hôte (`success.solid`, `stone.solid`…),
 * jamais des hex — c'est le branding Airflow qui les définit.
 */

export const API_URL = '/dag-gantt-plugin/api/runs';

import { DAY_END_HOUR_DEFAULT, DAY_END_HOUR_MIDNIGHT } from './time.js';

// Palette officielle Airflow 3 (verifiee dans le bundle UI :
// {failed:'failed.solid', planned:'stone.solid', queued:'queued.solid',
//  running:'running.solid', success:'success.solid'})
export const STATE_COLORS = {
  success: 'success.solid',
  failed: 'failed.solid',
  running: 'running.solid',
  queued: 'queued.solid',
  planned: 'stone.solid',
};
export const DEFAULT_COLOR = 'gray.solid';

const STATE_COLOR_BY_STATE = new Map(Object.entries(STATE_COLORS));

/** Couleur de l'état, `gray.solid` pour un état que l'hôte inventerait (un run inconnu doit rester peignable). */
export const stateColor = (state) => STATE_COLOR_BY_STATE.get(state) ?? DEFAULT_COLOR;
export const STATE_ORDER = ['queued', 'running', 'success', 'failed'];

export const LABEL_WIDTH = 400; // colonne de gauche : ~220 px pour le nom avant les badges (plancher 150 px)
export const BAR_HEIGHT = 14;
export const BAR_GAP = 3;
export const ROW_HEIGHT = BAR_HEIGHT + BAR_GAP; // pas vertical d'une lane (px)
export const MAX_LANES = 6;
export const NO_ITEMS = []; // array partagé : garde l'identity stable pour React.memo
export const REFRESH_MS = 30000; // rafraichissement leger (barres running + donnees)

export const MIN_COUNT_PX = 24; // place pour « 12× »
export const MIN_DUR_PX = 55; // place pour « 4m 12s »

// Tri des rangees de DAGs (valeurs partagees avec l'URL, cf. step URL sync).
// Le libellé dit le SENS : « 1er run » est chronologique (le plus tôt de la journée en haut),
// « Dernier run » est décroissant (la dernière activité en haut) — sans cette précision les deux
// se ressemblent trop pour être distingués.
export const SORT_OPTIONS = [
  { value: 'first', label: 'Tri : 1er run (ancien → récent)' },
  { value: 'last', label: 'Tri : Dernier run (récent → ancien)' },
  { value: 'name', label: 'Tri : Nom DAG' },
  { value: 'count', label: 'Tri : Nb de runs' },
  { value: 'duration', label: 'Tri : Durée max' },
];
export const DEFAULT_SORT = 'first';

export const PANEL_TABS = [
  { key: 'filters', label: 'Filtres', icon: '🔍' },
  { key: 'view', label: 'Affichage', icon: '⚙️' },
];

// Borne de journée, en heure **locale de fin** : la page du jour J couvre `[J-1 h, J h)`.
// Chaînes et non nombres : `<select>` rend et renvoie des chaînes, la valeur voyage donc telle
// quelle de l'URL au sélecteur (conversion chiffrée dans `parseDayEndHour`).
//
// Les heures 1 à 3 sont volontairement absentes : c'est la fenêtre où le passage à l'heure d'été
// supprime ou duplique une heure à Paris, et `new Date(y, m-1, d, 2)` y rend une valeur élastique.
// 24 (minuit du lendemain) = la journée calendaire : toujours proposée, mais ce n'est plus le défaut —
// c'est 19 h, voir `DAY_END_HOUR_DEFAULT` (`time.js`).
export const DAY_END_OPTIONS = [
  { value: '19', label: 'Fin de journée : 19:00' },
  { value: String(DAY_END_HOUR_MIDNIGHT), label: 'Fin de journée : Minuit' },
  { value: '12', label: 'Fin de journée : 12:00' },
  { value: '8', label: 'Fin de journée : 08:00' },
  { value: '7', label: 'Fin de journée : 07:00' },
  { value: '6', label: 'Fin de journée : 06:00' },
];

/** Forme chaîne de `DAY_END_HOUR_DEFAULT` : défaut du sélecteur et de l'URL quand elle ne porte
 *  aucun `?dayend=`. Les comparaisons **chiffrées** passent par `DAY_END_HOUR_DEFAULT` (`time.js`). */
export const DAY_END_DEFAULT = String(DAY_END_HOUR_DEFAULT);

/**
 * Liste d'étapes du champ « Ordre des groupes » quand l'URL n'a rien dit : **vide** ici,
 * c'est-à-dire détection automatique par fréquence (tag principal = le plus fréquent du DAG).
 *
 * Une liste non vide est **exclusive** (`primaryTagOf`) : un DAG qui ne porte aucun de ces tags
 * tombe dans « autre ». La remplir est donc une décision sur le référentiel de tags de
 * l'instance — elle se fait dans le champ ⚙️ Affichage (`?stages=…`), pas dans ce fichier.
 */
export const DEFAULT_STAGES = '';

/** Ce que porte `?stages=` quand le champ a été vidé volontairement (détection auto par fréquence) :
 *  sans ce mot, un réglage non vide ne serait jamais le défaut, donc jamais absent de l'URL. */
export const STAGES_AUTO = 'auto';

// Repères fixes de l'axe. La frontière UTC est en `fg`, le token de contraste maximum du thème
// (quasi-noir en clair, quasi-blanc en sombre) : ce bundle n'écrit **aucun** hex, les couleurs
// viennent du design system d'Airflow (README §2.3) — un hex « noir » serait invisible en thème
// sombre, exactement là où le repère sert le plus.
export const UTC_LINE_WIDTH = '1px';
export const UTC_LINE_COLOR = 'fg';
export const MARK_LINE_HEIGHT = '5px';

/**
 * Gris des traits verticaux de l'axe, dans le bandeau **et** dans les lignes de DAG :
 * `border.emphasized` = gray.300 en clair / gray.700 en sombre (tokens vérifiés dans le bundle de
 * l'hôte). Le palier du dessous (`border.subtle`, gray.50) était la cause du « je ne vois pas les
 * traits des 4 h » : sur un fond `bg.panel` blanc, il n'existe pas.
 */
export const GRID_LINE_COLOR = 'border.emphasized';

/**
 * Comment un run a été déclenché, en un regard dans l'infobulle : icône + mot.
 *
 * Les clés sont les valeurs de `DagRunType` côté Airflow (`run_type` de `/api/runs`) ; les deux types
 * d'assets partagent 🤖 parce que l'utilisateur n'a pas à distinguer une matérialisation d'un
 * déclenchement. Un type **absent de cette Map n'affiche aucune ligne** : mieux vaut rien qu'un
 * point d'interrogation inventé, et ça laisse la main à l'hôte quand il ajoutera un mode.
 */
export const RUN_TYPE_LABELS = new Map([
  ['scheduled', '⏰ programmé'],
  ['manual', '▶️ à la main'],
  ['asset_triggered', '🤖 asset'],
  ['asset_materialization', '🤖 asset'],
  ['operator_triggered', '🖱️ opérateur'],
  ['backfill', '⏳ backfill'],
]);

/** Libellé d'un mode de déclenchement, vide si on ne le connaît pas (donc pas de ligne). */
export const runTypeLabel = (type) => RUN_TYPE_LABELS.get(type) ?? '';


export const NBSP = '\u00a0';
