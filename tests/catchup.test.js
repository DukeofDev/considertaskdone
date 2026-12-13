// La suivante apparaît quand l'échéance est passée, que la tâche soit cochée ou non.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';
import { memoryApi } from '../js/memory.js';
import { upcomingOccurrence } from '../js/dates.js';
import { templateSheets, rowToTask, taskToRow } from '../js/schema.js';

const TUESDAY = new Date(2026, 11, 15, 20, 0);
function setup(now = TUESDAY) {
  const t = templateSheets('Alex');
  const api = memoryApi({ s1: { 'Tâches': t.tasks, 'Schéma': t.schema } });
  const store = (email = 'alex@exemple.test', at = now) => createStore(api, 's1', { email, now: () => at });
  const rows = () => api.data.s1['Tâches'].slice(1).filter((r) => r[1]);
  const run = async (s = store()) => s.catchUp((await s.load()).tasks);
  return { api, store, rows, run };
}
const weekly = (o = {}) => ({
  ...rowToTask([]), 'Tâche': 'Sortir les bacs', 'Assigné à': 'Alex', 'Statut': 'À faire', 'Type': 'Tâche',
  'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire', 'Échéance': '2026-12-14 09:00', ...o,
});
// Ligne écrite hors de l'outil (dashboard Muse, ou à la main) : pas de colonne X.
const byHand = (api, fields) => api.data.s1['Tâches'].push(taskToRow(weekly(fields)));

test('prochaine échéance à venir : un pas, ou le premier après maintenant', () => {
  const next = (due, f, now) => upcomingOccurrence(due, f, now);
  assert.equal(next('2026-12-14 09:00', 'Hebdomadaire', new Date(2026, 11, 1)), '2026-12-21 09:00');
  assert.equal(next('2026-12-14 09:00', 'Hebdomadaire', new Date(2027, 0, 5)), '2027-01-11 09:00');
  assert.equal(next('2026-12-14 09:00', 'Quotidienne', new Date(2026, 11, 20, 8, 0)), '2026-12-20 09:00');
  assert.equal(next('2026-12-14', 'Quotidienne', new Date(2026, 11, 20, 8, 0)), '2026-12-20');
  assert.equal(next('', 'Quotidienne', TUESDAY), '');
});

test('pas cochée, lundi 9 h passé : la suivante apparaît, l\'ancienne reste à faire', async () => {
  const { store, rows, run } = setup();
  await store().create(weekly());
  const created = await run();
  assert.deepEqual(created.map((t) => t['Échéance']), ['2026-12-21 09:00']);
  assert.equal(rows()[0][5], 'À faire');
  assert.equal(rows()[1][23], 'T-001');
  assert.deepEqual(await run(), []);
  assert.deepEqual(await run(store('sam@exemple.test')), []);
  assert.equal(rows().length, 2);
});

test('échéance pas encore passée : rien, même à la minute près ou le jour même sans heure', async () => {
  for (const due of ['2026-12-15 20:00', '2026-12-15', '2026-12-16 09:00']) {
    const { store, run } = setup();
    await store().create(weekly({ 'Échéance': due }));
    assert.deepEqual(await run(), [], due);
  }
});

test('trois semaines sans ouvrir : une seule suivante, à venir', async () => {
  const { store, rows, run } = setup(new Date(2027, 0, 5, 12, 0));
  await store().create(weekly());
  assert.deepEqual((await run()).map((t) => t['Échéance']), ['2027-01-11 09:00']);
  assert.equal(rows().length, 2);
});

test('supprimée, non récurrente, sans date ou série finie : rien', async () => {
  for (const o of [{ 'Statut': 'Annulé' }, { 'Récurrente ?': 'Non' }, { 'Échéance': '' }, { 'Fréquence': '' }, { 'Fin de récurrence': '2026-12-20' }]) {
    const { store, rows, run } = setup();
    await store().create(weekly(o));
    assert.deepEqual(await run(), [], JSON.stringify(o));
    assert.equal(rows().length, 1);
  }
});

test('supprimer la suivante arrête la série', async () => {
  const { store, rows, run } = setup();
  await store().create(weekly());
  await run();
  await store().update('T-002', { 'Statut': 'Annulé' });
  assert.deepEqual(await run(), []);
  assert.equal(rows().length, 2);
});

test('cocher l\'ancienne après coup ne crée pas de doublon', async () => {
  const { store, rows, run } = setup();
  await store().create(weekly());
  await run();
  const { created } = await store().update('T-001', { 'Statut': 'Fait', 'Terminé le': '2026-12-15 20:00' });
  assert.equal(created, null);
  assert.equal(rows().length, 2);
});

test('cochée très en retard : la suivante est à venir, pas déjà passée', async () => {
  const { store } = setup(new Date(2027, 0, 5, 12, 0));
  await store().create(weekly());
  const { created } = await store().update('T-001', { 'Statut': 'Fait' });
  assert.equal(created['Échéance'], '2027-01-11 09:00');
});

test('cochée hors de l\'outil (Muse ou feuille) : la suivante apparaît aussi', async () => {
  const { api, run } = setup();
  byHand(api, { 'ID': 'T-001', 'Statut': 'Fait' });
  assert.equal((await run()).length, 1);
});

test('série saisie à la main : seule la dernière engendre la suivante', async () => {
  const { api, rows, run } = setup();
  byHand(api, { 'ID': 'T-001', 'Échéance': '2026-11-30 09:00' });
  byHand(api, { 'ID': 'T-002', 'Échéance': '2026-12-07 09:00' });
  byHand(api, { 'ID': 'T-003', 'Échéance': '2026-12-21 09:00' });
  assert.deepEqual(await run(), []);
  assert.equal(rows().length, 3);
});

test('même titre, deux jours différents : deux séries distinctes', async () => {
  const { api, run } = setup();
  byHand(api, { 'ID': 'T-001', 'Échéance': '2026-12-14 09:00' });
  byHand(api, { 'ID': 'T-002', 'Échéance': '2026-12-10 09:00' });
  assert.deepEqual((await run()).map((t) => t['Échéance']).sort(), ['2026-12-17 09:00', '2026-12-21 09:00']);
});

test('deux appareils ouvrent en même temps : une seule suivante active', async () => {
  const { store, rows, run } = setup();
  await store().create(weekly());
  await Promise.all([run(store()), run(store('sam@exemple.test'))]);
  assert.equal(rows().filter((r) => r[23] === 'T-001' && r[5] === 'À faire').length, 1);
  assert.equal(new Set(rows().map((r) => r[0])).size, rows().length);
});
