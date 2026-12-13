import test from 'node:test';
import assert from 'node:assert/strict';
import { changeMembers } from '../js/members.js';
import { createStore } from '../js/store.js';
import { memoryApi } from '../js/memory.js';
import { COLUMNS, parseChoices, templateSheets, rowToTask, taskToRow } from '../js/schema.js';

test('ajouter un membre : nom nettoyé, placé à la fin', () => {
  assert.deepEqual(changeMembers(['Alex'], { to: '  Marie-Ève  ' }), ['Alex', 'Marie-Ève']);
});

test('noms refusés : vide, virgule, doublon, « Non assigné », trop long', () => {
  for (const to of ['', '   ', 'A, B', 'alex', 'non assigne', 'x'.repeat(41)]) {
    assert.throws(() => changeMembers(['Alex'], { to }), `accepté : « ${to} »`);
  }
});

test('renommer garde la place ; changer la casse de son propre nom est permis', () => {
  assert.deepEqual(changeMembers(['Alex', 'Sam'], { from: 'Alex', to: 'Alexe' }), ['Alexe', 'Sam']);
  assert.deepEqual(changeMembers(['alex'], { from: 'alex', to: 'Alex' }), ['Alex']);
  assert.throws(() => changeMembers(['Alex'], { from: 'Zoé', to: 'Zo' }), /introuvable/);
});

test('supprimer retire seulement ce nom', () => {
  assert.deepEqual(changeMembers(['Alex', 'Sam'], { from: 'Sam' }), ['Alex']);
});

const task = (fields) => taskToRow({ ...rowToTask([]), ...fields });
function setup({ schema = true } = {}) {
  const t = templateSheets('Alex');
  t.tasks.push(task({ 'ID': 'T-001', 'Tâche': 'Lait', 'Assigné à': 'Sam', 'Participants': 'Alex, Sam' }));
  const tabs = { 'Tâches': t.tasks, ...(schema && { 'Schéma': t.schema }) };
  const api = memoryApi({ f: tabs });
  return { api, store: createStore(api, 'f', { email: 'a@x' }) };
}
const listed = (api) => parseChoices(api.data.f['Schéma'])['Assigné à'];

test('les membres sont gardés dans l\'onglet Schéma de la feuille', async () => {
  const { api, store } = setup();
  assert.deepEqual(await store.saveMember({ to: 'Sam' }), ['Alex', 'Sam']);
  assert.deepEqual(listed(api), ['Non assigné', 'Alex', 'Sam']);
});

test('supprimer un membre ne touche pas à ses tâches', async () => {
  const { api, store } = setup();
  await store.saveMember({ to: 'Sam' });
  await store.saveMember({ from: 'Sam' });
  assert.deepEqual(listed(api), ['Non assigné', 'Alex']);
  assert.equal(api.data.f['Tâches'][1][COLUMNS.indexOf('Assigné à')], 'Sam');
});

test('renommer suit dans « Assigné à » et « Participants » des tâches', async () => {
  const { api, store } = setup();
  await store.saveMember({ to: 'Sam' });
  await store.saveMember({ from: 'Sam', to: 'Samuel' });
  assert.equal(api.data.f['Tâches'][1][COLUMNS.indexOf('Assigné à')], 'Samuel');
  assert.equal(api.data.f['Tâches'][1][COLUMNS.indexOf('Participants')], 'Alex, Samuel');
});

test('feuille sans onglet Schéma : il est créé au premier membre', async () => {
  const { api, store } = setup({ schema: false });
  assert.deepEqual(await store.saveMember({ to: 'Sam' }), ['Sam']);
  assert.deepEqual(listed(api), ['Non assigné', 'Sam']);
});
