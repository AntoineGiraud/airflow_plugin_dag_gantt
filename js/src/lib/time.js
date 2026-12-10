/**
 * Dates, formats et fenetre affichee — **fonctions pures**, sans React ni DOM
 * (`js/test/time.test.mjs`).
 *
 * Deux référentiels coexistent, et c'est le cœur du sujet :
 *
 * - les **horodatages de runs** arrivent de l'API en instants UTC absolus (`start_date` est typé
 *   `UtcDateTime` côté Airflow, donc `…+00:00`) : `Date.parse` rend l'instant, et le Gantt le dessine
 *   à l'heure locale du navigateur, comme le reste de l'UI Airflow ;
 * - la **journée** est locale elle aussi (`dayWindow`) : sinon la frontière de collection serait
 *   décalée de l'heure où dort le fuseau, et les runs du petit matin changeraient de page.
 *
 * Une « journée » n'est donc **jamais** une durée de 24 h : ce sont deux instants locaux
 * (`dayWindow`), seuls justes sur les jours de 23 h / 25 h d'un changement d'heure.
 */

export const DAY_MS = 24 * 3600 * 1000; // une durée nominale : jamais pour borner une journée
export const MIN_SPAN_MS = 3 * 3600 * 1000; // largeur mini de la fenetre en zoom auto : 3 h
export const MARGIN_RATIO = 0.05; // ~5 % d'air de chaque cote
export const TICK_STEPS_MIN = [5, 10, 15, 30, 60, 120, 240]; // paliers de graduation
export const MAX_TICKS = 12;

const pad2 = (n) => String(n).padStart(2, '0');

/** Date calendar locale d'un instant, en `AAAA-MM-JJ` (la forme du champ `date` et de l'URL). */
const localDateOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const todayLocal = () => localDateOf(new Date());

// Decale une date locale 'YYYY-MM-DD' de `days` jours (minuit local : pas de decalage UTC).
export const shiftDate = (iso, days) => {
  const [y, m, d] = (iso || todayLocal()).split('-').map(Number);
  if (!y || !m || !d) return todayLocal();
  const dt = new Date(y, m - 1, d + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
};

/**
 * Borne de la journée calendaire : 24 = minuit du lendemain, `[minuit J, minuit J+1)`.
 * Ce n'est **pas** le défaut (voir `DAY_END_HOUR_DEFAULT`) : les deux se distinguent parce que le
 * libellé des bornes (`dayBoundsLabel`) et l'infobulle du sélecteur décrivent une fenêtre décalée
 * dès qu'on n'est plus à minuit.
 */
export const DAY_END_HOUR_MIDNIGHT = 24;

/**
 * Heure de fin de journée par défaut : 19, la fin de la journée de travail.
 * Un run démarré à 20 h appartient donc déjà à la page du **lendemain** — c'est ce que fait déjà
 * la `logical_date` d'Airflow, et ce que voit un ingénieur qui ouvre le Gantt après 19 h.
 */
export const DAY_END_HOUR_DEFAULT = 19;

/** Heure de fin de journée dans 1..24, sinon le défaut : une URL ou une env var peut mentir. */
export const parseDayEndHour = (raw) => {
  const h = Number(raw);
  return Number.isInteger(h) && h >= 1 && h <= 24 ? h : DAY_END_HOUR_DEFAULT;
};

/**
 * Les deux instants (ms epoch) de la journée demandée, en **heure locale**.
 *
 * `dayEndHour` = heure locale où **se termine** la page du jour `dateStr` : `24` redonne
 * `[minuit J, minuit J+1)` (la journée calendaire), `19` (le défaut) donne `[J-1 19:00, J 19:00)` —
 * la nuit qui précède le jour choisi reste donc sur sa page, alignée sur la `logical_date` que lui
 * attribue déjà Airflow.
 *
 * Les bornes sont bâties sur des composants d'heure locale (`new Date(y, m-1, d, h)`), jamais en
 * ajoutant `DAY_MS` : un jour de changement d'heure dure 23 h ou 25 h, et une durée fixe décalerait
 * le bord droit d'une heure ces deux jours par an.
 */
export const dayWindow = (dateStr, dayEndHour = DAY_END_HOUR_DEFAULT) => {
  const [y, m, d] = (dateStr || todayLocal()).split('-').map(Number);
  if (!y || !m || !d) return dayWindow(todayLocal(), dayEndHour);
  const h = parseDayEndHour(dayEndHour);
  return {
    startMs: new Date(y, m - 1, d - 1, h).getTime(),
    endMs: new Date(y, m - 1, d, h).getTime(),
  };
};

/**
 * Les minuits **UTC** tombant dans `[startMs, endMs)` — un par fenêtre, deux sur une journée de
 * 25 h. Pur calcul d'instants : minuit UTC est un multiple exact de `DAY_MS`, donc ni fuseau ni
 * `zoneinfo` ici.
 */
export const utcMidnights = (startMs, endMs) => {
  const out = [];
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return out;
  for (let t = Math.ceil(startMs / DAY_MS) * DAY_MS; t < endMs; t += DAY_MS) out.push(t);
  return out;
};

/**
 * La date dont la fenêtre `[J-1 h, J h)` contient l'instant courant.
 *
 * Avec une fin de journée à minuit, `todayLocal()`. Avec la borne par défaut à 19 h, dès 19 h
 * passées la page « en cours » est celle qui a commencé ce soir : c'est elle qui porte la ligne
 * « maintenant ».
 * Sans ça, le bouton « aujourd'hui » ouvrirait chaque soir une page déjà refermée.
 */
export const currentWindowDate = (dayEndHour, nowMs = Date.now()) => {
  const now = new Date(nowMs);
  const today = localDateOf(now);
  return now.getHours() < parseDayEndHour(dayEndHour) ? today : shiftDate(today, 1);
};

/** Heures rondes des crans de repère : une journée locale découpée en quatre, visible d'un coup d'œil. */
const MARK_HOURS = [0, 4, 8, 12, 16, 20];

// Deux traits qui ne tombent pas à la même milliseconde près ne sont pas le même repère ; une
// minute absorbe les allers-retours Date <-> epoch sans jamais fusionner deux vraies graduations.
const MARK_DEDUPE_MS = 60_000;

/**
 * Crans de 4 h **alignés sur minuit local**, en simples repères : là où la grille étiquetée suit la
 * borne de journée (`buildTicks`), eux gardent les heures que l'œil cherche (« où est midi ? »).
 *
 * Un cran qui retombe sur une graduation déjà étiquetée est sauté : cas systématique quand la borne
 * est un multiple de 4 (12 h, 8 h), et l'empilement de deux traits superposés ne ferait que du bruit.
 *
 * Construit en heures locales jour par jour, pas en ajoutant 4 h à un anchor : un jour de
 * changement d'heure a cinq ou sept de ces heures, jamais six, et c'est le comportement juste.
 */
export const buildMarks = ({ windowStart, windowSpan, ticks = [] }) => {
  const end = windowStart + windowSpan;
  const taken = ticks.map((tick) => tick.t);
  const out = [];
  const day = new Date(windowStart);
  day.setHours(0, 0, 0, 0);
  // La fenêtre peut démarrer après le minuit du jour : on part du minuit d'avant pour ne manquer
  // aucun cran, les filtres ci-dessous font le tri.
  day.setDate(day.getDate() - 1);
  for (let guard = 0; guard < 40 && day.getTime() < end; guard += 1) {
    for (const hour of MARK_HOURS) {
      const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour).getTime();
      if (!(t >= windowStart && t < end)) continue;
      if (taken.some((tick) => Math.abs(tick - t) < MARK_DEDUPE_MS)) continue;
      out.push({
        t,
        pct: ((t - windowStart) / windowSpan) * 100,
        label: hour === 0 ? '00h' : '', // seule l'origine de la famille se nomme
      });
    }
    day.setDate(day.getDate() + 1);
  }
  return out;
};

export const fmtTimeMs = (ms) =>
  Number.isFinite(ms)
    ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';

export const fmtTime = (iso) => fmtTimeMs(Date.parse(iso));

/**
 * Durée **arrondie à la minute**, lisible d'un coup d'œil : `32 s`, `41 min`, `1 h 05`.
 *
 * Volontairement distincte de `fmtDuration` (à la seconde) : celle-ci équipe les infobulles, l'autre
 * reste dans les barres où la place compte plus que la précision de lecture.
 *
 * Les unités sont **tronquées**, jamais arrondies à la hausse : une durée écoulée de 41 m 41 s se lit
 * « 41 min » et non « 42 min » — promettre 42 minutes à un run qui en a pris 41 serait un mensonge,
 * et c'est exactement ce qu'un `Math.round` installait ici.
 */
export const fmtDurationRounded = (ms) => {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return `${Math.floor(ms / 1000)} s`;
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${pad2(rest)}` : `${Math.floor(minutes / 60)} h`;
};

export const fmtDuration = (ms) => {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};

export const fmtClock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// Jour court non ambigu (`08 déc.` / `Dec 08`) : un `08/12` ne dit rien à un navigateur en-US
// sur une vue qui s'affiche en MM/DD. Utilisé pour rappeler les bornes réelles d'une journée
// à borne décalée.
export const fmtDayShort = (ms) => new Date(ms).toLocaleDateString([], { day: '2-digit', month: 'short' });

/**
 * Date **et** heure d'un instant pour les infobulles : `08 déc. 02:58:02`.
 *
 * La date n'est pas un ornement : la journée par défaut court de 19 h à 19 h, donc une fenêtre en
 * chevauche deux calendaires — une heure seule ne dirait pas de quel jour est le run.
 */
export const fmtDateTime = (ms) =>
  Number.isFinite(ms) ? `${fmtDayShort(ms)} ${fmtTimeMs(ms)}` : '—';

// Étendue de la fenêtre en deux caractères pour la puce : « 9 h », « 45 min », « 24 h ».
export const fmtSpanShort = (ms) => {
  const h = Math.round(ms / 3600000);
  if (h >= 1) return `${h} h`;
  return `${Math.max(1, Math.round(ms / 60000))} min`;
};

// Plus petit palier tel qu'on garde <= MAX_TICKS graduations sur le span donne.
export const pickStepMs = (spanMs) => {
  const step = TICK_STEPS_MIN.find((m) => spanMs / (m * 60000) <= MAX_TICKS);
  return (step || TICK_STEPS_MIN.at(-1)) * 60000;
};

/* Fenetre affichee : journee complete [startMs, endMs), ou zoom sur les runs filtres
   (1er start -> derniere fin, MIN_SPAN_MS minimum, bornes arrondies sur le palier
   de graduation et clampées dans la journee). `day` = le couple de `dayWindow`. */
export const computeWindow = (runs, day, zoom, nowMs) => {
  const { startMs: dayStart, endMs: dayEnd } = day;
  const daySpan = dayEnd - dayStart; // 23 h / 25 h les jours de changement d'heure
  const full = { windowStart: dayStart, windowSpan: daySpan, zoomed: false };
  if (!zoom || runs.length === 0) return full;

  let t0 = Infinity;
  let t1 = -Infinity;
  runs.forEach((r) => {
    const s = Date.parse(r.start);
    if (Number.isNaN(s)) return; // run sans start exploitable : ignore
    const e = r.end ? Date.parse(r.end) : nowMs; // running / queued -> etire jusqu'a maintenant
    t0 = Math.min(t0, s);
    t1 = Math.max(t1, Number.isNaN(e) ? s : e);
  });
  if (!Number.isFinite(t0)) return full; // aucun run avec un start valide

  const margin = Math.max((t1 - t0) * MARGIN_RATIO, 60000); // au moins 1 min d'air
  t0 -= margin;
  t1 += margin;
  if (t1 - t0 < MIN_SPAN_MS) {
    const mid = (t0 + t1) / 2; // run isolé / journee tres chargee -> 3 h centrees
    t0 = mid - MIN_SPAN_MS / 2;
    t1 = mid + MIN_SPAN_MS / 2;
  }
  if (t1 - t0 >= daySpan) return full;

  // Arrondi sur le palier de graduation, aligne sur la borne de journée (pas sur l'epoch :
  // les decalages de fuseau ne sont pas tous ronds).
  const stepMs = pickStepMs(t1 - t0);
  const align = (t, dir) => dayStart + dir((t - dayStart) / stepMs) * stepMs;
  t0 = align(t0, Math.floor);
  t1 = align(t1, Math.ceil);
  // Clamp dans la journee : si un bord depasse, on glisse la fenetre de l'autre cote.
  const span = Math.min(t1 - t0, daySpan);
  t0 = Math.min(Math.max(t0, dayStart), dayEnd - span);
  t1 = t0 + span;
  return { windowStart: t0, windowSpan: t1 - t0, zoomed: true };
};

/**
 * Graduations adaptees a la fenetre : palier choisi pour rester <= MAX_TICKS traits, aligne
 * sur la borne de journée (`dayStart`, le `startMs` de `dayWindow`) — sinon les traits
 * glisseraient selon la fenetre. En dessous de l'heure, `HH:MM`, au-dela `HHh`.
 *
 * Avec une fin de journée à 19 h, la premiere graduation part donc de 19 h : c'est voulu, la
 * grille suit la borne choisie, et les crans de `buildMarks` gardent les heures rondes locales.
 */
export const buildTicks = ({ windowStart, windowSpan, dayStart }) => {
  const stepMs = pickStepMs(windowSpan);
  const out = [];
  const first = dayStart + Math.ceil((windowStart - dayStart) / stepMs) * stepMs;
  const end = windowStart + windowSpan;
  for (let t = first; t <= end + 1; t += stepMs) {
    const d = new Date(t);
    const label =
      stepMs < 3600000
        ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : `${String(d.getHours()).padStart(2, '0')}h`;
    out.push({ t, pct: ((t - windowStart) / windowSpan) * 100, label });
  }
  return out;
};
