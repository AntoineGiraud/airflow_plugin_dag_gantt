/**
 * Tests du contenu des infobulles — **sans React ni DOM** :
 *
 *   bun ./test/tipText.test.mjs
 *
 * Le contrat n'est plus une chaîne plate mais un contenu structuré (`{title, meta, lines}`) : c'est
 * ce qui permet de mettre le **nom du DAG en gras** côté rendu. Ce fichier vérifie donc ce qui se
 * dit — et surtout ce qui ne se dit **plus** : ni `run_id`, ni liste de runs.
 */
import assert from 'node:assert/strict';
import { fmtDateTime, fmtDurationRounded } from '../src/lib/time.js';
import { clip, TIP_DELAY_MS, TIP_MAX_WIDTH, tipContentFor } from '../src/lib/tipText.js';

const START = Date.parse('2026-12-08T02:58:02');
const MIN = 60_000;

// Un item « run isolé » dans la forme que produit `runItem` (agrégation.js).
const runItem = (over = {}) => ({
  kind: 'run',
  dagId: 'ingestion_stargate_bdf_source',
  state: 'success',
  states: { success: 1 },
  runTypes: { scheduled: 1 },
  count: 1,
  startMs: START,
  endMs: START + 41 * MIN + 41_000,
  open: false,
  run: { run_id: 'scheduled__2026-12-08T02:58:02+00:00' },
  ...over,
});

// Un item « bucket » (plusieurs runs fusionnés) : les surcharges gagnent, sinon un `count` testé
// serait écrasé par le défaut.
const bucketItem = (over = {}) => ({
  ...runItem(over),
  kind: 'bucket',
  count: 12,
  states: { success: 11, failed: 1 },
  runTypes: { scheduled: 11, manual: 1 },
  runs: [],
  ...over,
});

let checks = 0;
const it = (name, fn) => {
  fn();
  checks += 1;
  console.log(`  ok  ${name}`);
};

it('rien à survoler = aucun contenu (et pas un objet vide)', () => {
  assert.equal(tipContentFor(null), null);
  assert.equal(tipContentFor(undefined), null);
});

it('run isolé : titre = nom du DAG, meta = le déclenchement', () => {
  const tip = tipContentFor(runItem());
  assert.equal(tip.title, 'ingestion_stargate_bdf_source', 'le nom du DAG est le titre, donc en gras au rendu');
  assert.equal(tip.meta, '⏰ programmé');
});

it('run isolé : ligne de départ avec la date, puis la durée arrondie', () => {
  const tip = tipContentFor(runItem());
  assert.deepEqual(tip.lines, [
    fmtDateTime(START),
    `⏱️ ${fmtDurationRounded(41 * MIN + 41_000)}`,
  ]);
  assert.match(tip.lines[0], /02:58:02/, 'l\'heure de départ est bien celle du run');
  assert.equal(tip.lines[1], '⏱️ 41 min', '41 min 41 s se lisent 41 min');
});

it('plus de run_id nulle part dans l\'infobulle', () => {
  const tip = tipContentFor(runItem());
  const text = JSON.stringify(tip);
  assert.ok(!text.includes('scheduled__'), `le run_id a fui dans le contenu : ${text}`);
  assert.ok(!text.includes('2026-12-08T'), 'ni l\'instant brut au format ISO');
});

it('run en cours : la durée le dit, sinon on la lirait close', () => {
  const tip = tipContentFor(runItem({ open: true, endMs: START + 10 * MIN }));
  assert.equal(tip.lines[1], '⏱️ 10 min (en cours)');
});

it('bucket : compteur de runs + récap des déclenchements, puis les états', () => {
  const tip = tipContentFor(bucketItem());
  assert.equal(tip.meta, '12 runs · ⏰ programmé ×11 · ▶️ à la main ×1');
  assert.equal(tip.lines[0], 'success 11 · failed 1', 'la répartition explique la couleur rouge');
  assert.equal(tip.lines.length, 3, 'états, départ, durée — rien de plus');
});

it('bucket : plus de liste de run_ids, ni de « … +N autres »', () => {
  const tip = tipContentFor(bucketItem({ count: 40 }));
  const text = JSON.stringify(tip);
  assert.ok(!text.includes('autres'), `liste de runs revenue : ${text}`);
  assert.equal(tip.meta.startsWith('40 runs · '), true, 'le compteur, lui, reste');
});

it('deux modes d\'asset partagent 🤖 et se combinent en un seul bloc', () => {
  const tip = tipContentFor(
    bucketItem({ runTypes: { asset_triggered: 2, asset_materialization: 1 }, count: 3 })
  );
  assert.equal(tip.meta, '3 runs · 🤖 asset', 'un seul mode affiché = pas de compteurs redondants');
});

it('bucket mono-mode : le compteur du meta suffit, pas de ×12', () => {
  const tip = tipContentFor(bucketItem({ runTypes: { scheduled: 12 } }));
  assert.equal(tip.meta, '12 runs · ⏰ programmé');
});

it('mode de déclenchement inconnu : aucune ligne inventée', () => {
  const tip = tipContentFor(runItem({ runTypes: { quantic_scheduled: 1 } }));
  assert.equal(tip.meta, '', 'rien à dire = rien affiché');
});

it('run sans état connu dans un bucket : pas de ligne d\'états vide', () => {
  const tip = tipContentFor(bucketItem({ states: {} }));
  assert.equal(tip.lines[0], fmtDateTime(START), 'le départ prend la première ligne');
});

it('réglages du tooltip inchangés (délai de 100 ms, largeur 380 px)', () => {
  assert.equal(TIP_DELAY_MS, 100);
  assert.equal(TIP_MAX_WIDTH, 380);
});

it('clip tronque avec une point de suspension, jamais en plein mot', () => {
  assert.equal(clip('abcdefghij', 5), 'abcd…');
  assert.equal(clip('court', 10), 'court');
});

console.log(`tipText.test.mjs : ${checks} tests passés`);
