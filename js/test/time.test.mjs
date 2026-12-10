/**
 * Tests des formats, de la fenêtre affichée et des graduations — **sans React ni DOM** :
 *
 *   bun ./test/time.test.mjs
 *
 * Le Gantt dessine en heures **locales** : les tests construisent donc des dates sans
 * décalage (`2026-11-10T09:00:00`) et n'attendent que des valeurs relatives.
 */
import assert from 'node:assert/strict';

/* Le Gantt dessine d'après l'heure **locale** : le fuseau de la machine ne doit donc pas décider de
   ce que ce fichier prouve. Fixé ici, avant toute utilisation de `Date`, sur un fuseau qui pratique
   le changement d'heure — c'est exactement là qu'un `+ 24 h` ment. */
process.env.TZ = 'Europe/Paris';

import {
  buildMarks,
  buildTicks,
  computeWindow,
  currentWindowDate,
  dayWindow,
  fmtClock,
  fmtDateTime,
  fmtDayShort,
  fmtDuration,
  fmtDurationRounded,
  fmtSpanShort,
  fmtTimeMs,
  parseDayEndHour,
  pickStepMs,
  shiftDate,
  todayLocal,
  utcMidnights,
} from '../src/lib/time.js';

const DAY = '2026-11-10';
const DAY_START = Date.parse(`${DAY}T00:00:00`);
const H = 3600_000;
const M = 60_000;
// `computeWindow` attend le couple de bornes de `dayWindow`, plus un unique `dayStart` + 24 h.
const DAY_BOUNDS = { startMs: DAY_START, endMs: DAY_START + 24 * H };
const at = (h, m = 0) => new Date(DAY_START + h * H + m * M).toISOString();
// `end: null` == run **en cours** (la fenêtre s'étire alors jusqu'à `nowMs`).
const run = (h, m = 0, endH = null, endM = 0) => ({
  start: at(h, m),
  end: endH === null ? null : at(endH, endM),
});
const done = (h, m = 0, dh = 0, dm = 30) => run(h, m, h + dh, dm); // run terminé sous `dh` h

/* ------------------------------- dates ------------------------------- */

assert.match(todayLocal(), /^\d{4}-\d{2}-\d{2}$/, 'todayLocal renvoie un ISO local AAAA-MM-JJ');
assert.equal(shiftDate('2026-11-10', 1), '2026-11-11', 'jour suivant');
assert.equal(shiftDate('2026-11-01', -1), '2026-10-31', 'jour précédent, change de mois');
assert.equal(shiftDate('2026-03-01', -1), '2026-02-28', 'borne de mois non bissextile');
assert.equal(shiftDate('2024-03-01', -1), '2024-02-29', 'borne de mois bissextile');

/* ------------------------------- journée = deux instants ------------------------------- */

const parisAt = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();

// Borne à minuit = la journée calendaire, à la milliseconde près : ce que le Gantt affichait avant,
// et ce que voit quiconque remet le sélecteur sur « Minuit ».
const midnight = dayWindow('2026-11-10', '24');
assert.equal(midnight.startMs, Date.parse('2026-11-10T00:00:00'), 'borne 24 : départ à minuit local');
assert.equal(midnight.endMs, Date.parse('2026-11-11T00:00:00'), 'borne 24 : fin à minuit local du lendemain');

// Borne à 19 h : le **défaut**. La page du 10 couvre le 9 19:00 → 10 19:00 (la nuit qui précède
// reste sur sa page), donc `dayWindow(date)` sans heure doit tomber là et non sur la calendaire.
const evening = dayWindow('2026-11-10', '19');
assert.equal(dayWindow('2026-11-10').startMs, evening.startMs, 'heure omise = borne par défaut (19 h)');
assert.equal(evening.startMs, parisAt(2026, 11, 9, 19), 'borne 19 : départ à 19:00 la veille');
assert.equal(evening.endMs, parisAt(2026, 11, 10, 19), 'borne 19 : fin à 19:00 du jour choisi');

// Deux pages qui se suivent ne se recouvrent pas et ne laissent aucun trou : sans cette propriété,
// des runs disparaîtraient entre deux journées — le symptôme qui a ouvert le dossier.
assert.equal(dayWindow('2026-11-11', '19').startMs, evening.endMs, 'aucun trou entre deux pages à 19 h');
assert.equal(dayWindow('2026-11-11', '24').startMs, midnight.endMs, 'aucun trou entre deux pages à minuit');

// Les deux journées que `+ 24 h` rate : 23 h le 29 mars 2026, 25 h le 25 octobre 2026 (Paris).
const span = (date, hour) => dayWindow(date, hour).endMs - dayWindow(date, hour).startMs;
assert.equal(span('2026-03-29', '24'), 23 * H, 'journée de 23 h au printemps');
assert.equal(span('2026-10-25', '24'), 25 * H, 'journée de 25 h à l\'automne');
assert.equal(span('2026-03-29', '19'), 23 * H, 'la fenêtre de 19 h qui contient le printemps fait 23 h');
assert.equal(span('2026-10-25', '19'), 25 * H, 'la fenêtre de 19 h qui contient l\'automne fait 25 h');

// Une heure de borne fautive (URL écrite à la main, env var hors bornes) retombe sur le défaut, 19 h.
assert.equal(parseDayEndHour('19'), 19, 'chaîne chiffrée acceptée, c\'est la forme du <select>');
assert.equal(parseDayEndHour(7), 7, 'nombre accepté aussi');
assert.equal(parseDayEndHour('0'), 19, '0 n\'est pas une heure de fin');
assert.equal(parseDayEndHour('25'), 19, 'hors bornes 1..24');
assert.equal(parseDayEndHour('nuit'), 19, 'non chiffré = défaut');
assert.equal(parseDayEndHour('19.5'), 19, 'une demi-heure n\'est pas une heure pleine');

// « Aujourd'hui » suit la fenêtre qui contient l'instant courant, sinon le bouton ouvrirait chaque
// soir une page déjà refermée (et sans la ligne « maintenant »).
const MORNING = parisAt(2026, 12, 9, 8, 30);
const EVENING = parisAt(2026, 12, 9, 20, 30);
assert.equal(currentWindowDate('24', MORNING), '2026-12-09', 'à minuit de borne, le matin = le jour même');
assert.equal(currentWindowDate('24', EVENING), '2026-12-09', 'et le soir aussi');
assert.equal(currentWindowDate('19', MORNING), '2026-12-09', '19 h : à 08:30, la fenêtre en cours est bien celle du 9');
assert.equal(currentWindowDate('19', EVENING), '2026-12-10', '19 h : à 20:30, on est dans la fenêtre ouverte ce soir');

/* ------------------------------- repères UTC ------------------------------- */

// Minuit UTC d'une journée calendaire parisienne d'hiver : une seule occurrence, à 01:00 local.
// C'est la frontière qui avalait les runs du petit matin ; elle doit rester trouvable à l'œil.
const winter = dayWindow('2026-11-10', '24');
assert.deepEqual(
  utcMidnights(winter.startMs, winter.endMs),
  [winter.startMs + H],
  'un seul minuit UTC, une heure après le bord gauche en hiver'
);
// Minuit UTC d'une journée calendaire parisienne **d'été** : deux heures après le bord gauche, pas
// une. C'est la durée du trou qui faisait disparaître les runs — 1 h en hiver, 2 h en été — et elle
// se lit directement sur l'axe.
const summer = dayWindow('2026-07-10', '24');
assert.deepEqual(
  utcMidnights(summer.startMs, summer.endMs),
  [summer.startMs + 2 * H],
  'en été, 00h UTC tombe à 02:00 local'
);

// Contrat de la fonction, pris directement : `[start, end)` borné, et deux occurrences sur une
// fenêtre de 25 h ouverte exactement sur un minuit UTC.
assert.deepEqual(utcMidnights(Date.UTC(2026, 10, 10), Date.UTC(2026, 10, 10) + 25 * H), [
  Date.UTC(2026, 10, 10),
  Date.UTC(2026, 10, 11),
]);
assert.deepEqual(utcMidnights(Date.UTC(2026, 10, 10), Date.UTC(2026, 10, 10) + 24 * H), [
  Date.UTC(2026, 10, 10),
], 'bornes exclusives : le minuit de fin n\'est pas du jour suivant');
assert.deepEqual(utcMidnights(Number.NaN, 10), [], 'bornes non finies = pas de repère, pas d\'infini');

/* ------------------------------- crans de 4 h ------------------------------- */

// Une grille déjà étiquetée toutes les 2 h sur minuit n'a besoin d'aucun cran : les six heures rondes
// sont toutes des graduations. C'est le dédoublonnage du plan, et ce qui évite deux traits empilés.
const evenTicks = buildTicks({ windowStart: winter.startMs, windowSpan: 24 * H, dayStart: winter.startMs });
assert.deepEqual(
  buildMarks({ windowStart: winter.startMs, windowSpan: 24 * H, ticks: evenTicks }),
  [],
  'aucun cran quand toutes les heures rondes sont déjà graduées'
);

// Borne à 19 h : les graduations tombent sur des heures impaires, les crans gardent les leurs.
const eveningTicks = buildTicks({ windowStart: evening.startMs, windowSpan: evening.endMs - evening.startMs, dayStart: evening.startMs });
const eveningMarks = buildMarks({ windowStart: evening.startMs, windowSpan: evening.endMs - evening.startMs, ticks: eveningTicks });
assert.equal(eveningMarks.length, 6, '20h la veille, puis 00, 04, 08, 12, 16 h — la borne de fin est exclusive');
assert.equal(eveningMarks.filter((m) => m.label).length, 1, 'une seule famille porte un nom : minuit');
assert.ok(eveningMarks.every((m, i) => i === 0 || m.pct > eveningMarks[i - 1].pct), 'et dans l\'ordre de lecture');

// Changement d'heure : l'escalier de graduations, avancé de 2 h en 2 h **absolues**, se retrouve sur
// des heures paires après le saut (02 h n'existe pas, le cran suivant se pose à 04 h). Les crans qui
// s'y posent disparaissent, il ne reste que 20 h la veille et minuit — et l'axe ne dit rien deux fois.
const springWindow = dayWindow('2026-03-29', '19');
const springSpan = springWindow.endMs - springWindow.startMs;
const springMarks = buildMarks({
  windowStart: springWindow.startMs,
  windowSpan: springSpan,
  ticks: buildTicks({ windowStart: springWindow.startMs, windowSpan: springSpan, dayStart: springWindow.startMs }),
});
assert.deepEqual(
  springMarks.map((m) => new Date(m.t).getHours()),
  [20, 0],
  'seuls les crans non déjà gradués restent, et ils gardent une heure ronde locale'
);
assert.equal(springMarks.filter((m) => m.label).length, 1, 'minuit se nomme, 20 h non');
assert.ok(springMarks.every((m, i) => i === 0 || m.t > springMarks[i - 1].t), 'instants strictement ordonnés');

/* ------------------------------- formats ------------------------------- */

assert.equal(fmtDuration(0), '0s');
assert.equal(fmtDuration(59_000), '59s');
assert.equal(fmtDuration(65_000), '1m 5s', 'minutes + secondes');
assert.equal(fmtDuration(2 * H + 30 * M), '2h 30m');
assert.equal(fmtDuration(-1), '—', 'durée négative = tiret, pas « -1s »');
assert.equal(fmtDuration(Number.NaN), '—', 'durée non finie = tiret');

// fmtDurationRounded = ce que dit l'infobulle : une seule unité, **tronquée**, jamais « 41m 41s ».
assert.equal(fmtDurationRounded(0), '0 s');
assert.equal(fmtDurationRounded(32_000), '32 s', 'sous la minute, en secondes');
assert.equal(fmtDurationRounded(61_000), '1 min', 'à peine plus d\'une minute = 1 min');
assert.equal(fmtDurationRounded(41 * M + 41_000), '41 min', 'une durée écoulée ne s\'arrondit pas à la hausse');
assert.equal(fmtDurationRounded(59 * M + 59_000), '59 min', 'et ne devient jamais « 60 min »');
assert.equal(fmtDurationRounded(3_599_000), '59 min', 'une heure moins deux secondes reste 59 min');
assert.equal(fmtDurationRounded(2 * H + 30 * M), '2 h 30', 'au-delà de l\'heure, heures + minutes');
assert.equal(fmtDurationRounded(2 * H + 59 * M + 59_000), '2 h 59', 'les minutes de reste se tronquent aussi');
assert.equal(fmtDurationRounded(2 * H), '2 h', 'pas de « 2 h 00 »');
assert.equal(fmtDurationRounded(-1), '—', 'durée négative = tiret');
assert.equal(fmtDurationRounded(Number.NaN), '—', 'durée non finie = tiret');

// fmtDateTime = date + heure : la fenêtre par défaut (19 h → 19 h) chevauche deux calendaires, une
// heure seule ne dirait pas de quel jour est le run. Locale, donc comparée à ses deux moitiés.
assert.equal(fmtDateTime(DAY_START), `${fmtDayShort(DAY_START)} ${fmtTimeMs(DAY_START)}`);
assert.equal(fmtDateTime(Number.NaN), '—', 'instant non fini = tiret');

// fmtSpanShort = **une seule** unité, arrondie : c'est ce que lit la puce de fenêtre.
assert.equal(fmtSpanShort(9 * H), '9 h');
assert.equal(fmtSpanShort(29 * M), '29 min', 'sous la demi-heure, en minutes');
// **Quirk assumé** : l'arrondi se fait à l'heure dès 30 min — une fenêtre de 45 min
// s'affiche « 1 h ». Choix historique de la puce, gardé tel quel par le refactor.
assert.equal(fmtSpanShort(45 * M), '1 h');
assert.equal(fmtSpanShort(24 * H), '24 h');
assert.equal(fmtSpanShort(9 * H + 29 * M), '9 h', 'arrondi à l\'heure la plus proche');

// Locaux : on ne compare pas à une chaîne (l'hôte peut être en hour12), mais au format.
assert.equal((fmtClock(DAY_START + 7.5 * H).match(/:/g) || []).length, 1, 'fmtClock = HH:MM');
assert.equal((fmtTimeMs(DAY_START).match(/:/g) || []).length, 2, 'fmtTimeMs = HH:MM:SS');
assert.equal(fmtTimeMs(Number.NaN), '—', 'borne non finie = tiret');

/* ------------------------------- fenêtre ------------------------------- */

// Journée complète : bornes 00:00 → 24:00, `zoomed` faux.
const full = computeWindow([done(9), done(10, 0, 1, 0)], DAY_BOUNDS, false, DAY_START + 12 * H);
assert.equal(full.windowStart, DAY_START, 'zoom journée : départ à minuit');
assert.equal(full.windowSpan, 24 * H, 'zoom journée : 24 h');
assert.equal(full.zoomed, false);

// Zoom auto : la fenêtre épouse les runs, avec un peu d'air de chaque côté.
const zoom = computeWindow([done(9), done(10, 0, 1, 0)], DAY_BOUNDS, true, DAY_START + 23 * H);
assert.ok(zoom.zoomed, 'zoom auto signalé');
assert.equal(zoom.windowSpan, 3 * H, 'deux runs proches : plancher de 3 h, centré sur l\'activité');
assert.ok(zoom.windowStart < DAY_START + 9 * H, 'de l\'air avant le premier run');
assert.ok(zoom.windowStart + zoom.windowSpan > DAY_START + 11 * H, 'de l\'air après le dernier');

// Un run **en cours** doit entrer dans la fenêtre sinon la barre sort du cadre.
const live = computeWindow([run(9, 0, 9, 30), run(20)], DAY_BOUNDS, true, DAY_START + 20.5 * H);
assert.ok(live.windowStart + live.windowSpan >= DAY_START + 20.5 * H, 'la fenêtre suit un run en cours');

// Sous le plancher de 3 h, on garde 3 h de large (une fenêtre d'une minute serait inutilisable).
const tiny = computeWindow([done(12, 0, 0, 10), done(12, 5, 0, 10)], DAY_BOUNDS, true, DAY_START + 13 * H);
assert.ok(tiny.windowSpan >= 3 * H, `largeur minimale de 3 h, obtenu ${tiny.windowSpan / M} min`);

// Pas de run du tout : on retombe sur la journée, jamais sur un span nul (division par zéro
// dans le positionnement des barres).
const empty = computeWindow([], DAY_BOUNDS, true, DAY_START + 12 * H);
assert.equal(empty.windowSpan, 24 * H, 'journée vide = 24 h');

/* ------------------------------- graduations ------------------------------- */

// Le plus petit palier qui garde <= 12 traits : 1 h = 12 traits de 5 min, 9 h = 9 traits
// d'une heure (le palier 30 min en ferait 18), une journée = 12 traits de 2 h.
assert.equal(pickStepMs(1 * H), 5 * M, 'une heure => un trait par 5 min');
assert.equal(pickStepMs(9 * H), H, '9 h => un trait par heure');
assert.equal(pickStepMs(24 * H), 2 * H, 'une journée => un trait par 2 h');
assert.equal(pickStepMs(100 * H), 4 * H, 'au-delà des paliers, on s\'arrête au plus grand');

const ticks = buildTicks({
  windowStart: DAY_START + 7 * H,
  windowSpan: 9 * H,
  dayStart: DAY_START,
});
assert.ok(ticks.length > 0 && ticks.length <= 12, `<= 12 graduations, obtenu ${ticks.length}`);
assert.deepEqual(
  ticks.map((t) => t.label),
  ['07h', '08h', '09h', '10h', '11h', '12h', '13h', '14h', '15h', '16h'],
  'traits alignés sur les heures rondes, pas décalés selon la fenêtre'
);
assert.ok(Math.abs(ticks[0].pct) < 1e-9, 'le premier trait est au bord gauche');
assert.ok(Math.abs(ticks[ticks.length - 1].pct - 100) < 1e-9, 'le dernier est au bord droit');

// En dessous de l'heure, le libellé passe à l'heure + minutes — via `toLocaleTimeString`,
// donc **dépendant du locale** du navigateur (en-US ajoute « AM ») : on assertheure +
// minutes, pas la chaîne exacte. Les libellés « HHh » au-dessus de l'heure, eux, sont
// formatés à la main et donc invariants.
const dense = buildTicks({ windowStart: DAY_START + 9 * H, windowSpan: 45 * M, dayStart: DAY_START });
assert.match(dense[0].label, /09:00/, `HH:MM contenu dans le libellé, obtenu ${dense[0].label}`);
assert.ok(dense.length >= 9, `un trait par palier de 5 min sur 45 min, obtenu ${dense.length}`);

console.log(`time.test.mjs : ${'formats, dates, fenêtre et graduations — ok'}`);
