/**
 * Contenu des infobulles — **fonction pure**, sans React (`js/test/tipText.test.mjs`).
 *
 * Construit **a la demande**, uniquement pour la barre survolee : la version historique
 * concatenait le texte des ~1270 infobulles a chaque render (une frappe dans « Nom du DAG »
 * declenchait 1270 concatinations + une re-creation du DOM, 3 a 6 s sous charge).
 *
 * Renvoie un **contenu structuré** (`{title, meta, lines}`) et non plus une chaîne : le nom du DAG
 * doit être en **gras**, ce qu'une chaîne rend impossible. `HoverTip` pose les styles, ce fichier
 * décide ce qui se dit.
 *
 * Ce qui s'y dit, depuis le retour utilisateur du 10/12 : **qui** (le DAG), **comment** il a été
 * déclenché (⏰ / ▶️ / 🤖), **quand** il est parti et **combien de temps** il a pris. Plus le `run_id`
 * ni la liste des runs d'un bucket : ces informations se lisent sur la page native que la barre ouvre.
 */

import { fmtDateTime, fmtDurationRounded } from './time.js';
import { runTypeLabel } from './constants.js';

export const TIP_DELAY_MS = 100; // même ressenti que l'ancien openDelay des TooltipRoot
export const TIP_MAX_WIDTH = 380;

export const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Répartition par état, la plus nombreuse en tête : `success 11 · failed 1`. */
const stateRepartition = (states) =>
  Object.entries(states || {})
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([state, count]) => `${state} ${count}`)
    .join(' · ');

/**
 * Récap des modes de déclenchement présents : `⏰ programmé` sur un run, `⏰ programmé ×11 · ▶️ à la
 * main ×1` sur un bucket. Les deux types d'assets portent le même label et se **combinent** : deux
 * 🤖 côte à côte ne renseigneraient personne.
 *
 * Les compteurs ne s'affichent que sur un bucket **et** quand plusieurs modes s'y partagent la
 * barre : sur un run unique comme sur un bucket mono-mode, le « 12 runs » du meta dit déjà combien.
 */
const typeRepartition = (runTypes, withCounts) => {
  const byLabel = new Map();
  Object.entries(runTypes || {}).forEach(([type, count]) => {
    const label = runTypeLabel(type);
    if (!label) return; // mode inconnu de cette Map : on ne l'invente pas
    byLabel.set(label, (byLabel.get(label) || 0) + count);
  });
  const detailed = withCounts && byLabel.size > 1;
  return Array.from(byLabel.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label, count]) => (detailed ? `${label} ×${count}` : label))
    .join(' · ');
};

/**
 * Ce que dit l'infobulle d'une barre, ou `null` s'il n'y a rien à dire.
 *
 * - une ligne de **départ** avec la date : la journée par défaut court de 19 h à 19 h, donc deux
 *   calendaires se partagent l'axe ;
 * - une **durée tronquée** à la minute inférieure (`⏱️ 41 min`), marquée « (en cours » quand le run
 *   n'est pas fini — la barre est alors étirée jusqu'à maintenant, le dire évite de la lire comme une
 *   durée close ;
 * - pour un bucket, le nombre de runs et la répartition par état : c'est ce qui **explique la
 *   couleur** d'une barre qui en fusionne douze.
 */
export const tipContentFor = (item) => {
  if (!item) return null;
  const duration = item.endMs - item.startMs;
  const grouped = item.kind === 'bucket' && item.count > 1;
  const types = typeRepartition(item.runTypes, grouped);
  const lines = [];
  if (grouped) {
    const states = stateRepartition(item.states);
    if (states) lines.push(states);
  }
  lines.push(fmtDateTime(item.startMs));
  lines.push(`⏱️ ${fmtDurationRounded(duration)}${item.open ? ' (en cours)' : ''}`);

  return {
    title: item.dagId,
    meta: [grouped ? `${item.count} runs` : '', types].filter(Boolean).join(' · '),
    lines,
  };
};
