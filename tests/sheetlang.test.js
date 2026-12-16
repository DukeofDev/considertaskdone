import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetLanguage } from '../js/sheetlang.js';
import { createStore } from '../js/store.js';
import { memoryApi } from '../js/memory.js';
import { COLUMNS, BASE_CHOICES, TASKS_TAB, SCHEMA_TAB, templateSheets, rowToTask } from '../js/schema.js';

const NOW = () => new Date(2026, 11, 12, 15, 0);
const draft = (over = {}) => ({ ...rowToTask([]), 'Tâche': 'Call the garage', 'Assigné à': 'Alex', 'Statut': 'À faire', 'Priorité': 'Haute',
  'Type': 'Rendez-vous', 'Rappel ?': 'Oui', 'Fréquence du rappel': '1 jour avant, 1h avant', 'Catégorie': 'Santé', ...over });
const tabs = () => { const t = templateSheets('Alex'); return { [TASKS_TAB]: t.tasks, [SCHEMA_TAB]: t.schema }; };

async function english() {
  const raw = memoryApi({});
  const api = sheetLanguage(raw);
  const id = await api.create('ConsiderTaskDone', tabs(), 'en');
  const store = createStore(api, id, { email: 'alex@exemple.test', now: NOW });
  return { raw, api, id, store, sheet: () => raw.data[id] };
}

test('feuille anglaise : onglets, colonnes et listes en anglais dans Google', async () => {
  const { sheet } = await english();
  assert.deepEqual(Object.keys(sheet()), ['Tasks', 'Schema']);
  assert.deepEqual(sheet().Tasks[0].slice(0, 6), ['ID', 'Task', 'Description', 'Assigned to', 'Due', 'Status']);
  const status = sheet().Schema.find((r) => r[1] === 'Status');
  assert.deepEqual([status[0], status[5]], ['Tasks', 'To do, In progress, Done, Cancelled']);
  assert.equal(sheet().Schema.find((r) => r[1] === 'Assigned to')[5], 'Unassigned, Alex');
});

test('feuille anglaise : les valeurs s\'écrivent en anglais et se relisent comme les autres', async () => {
  const { store, sheet } = await english();
  await store.create(draft());
  const row = sheet().Tasks[1];
  assert.deepEqual([row[5], row[10], row[11], row[12], row[14], row[16]],
    ['To do', 'Yes', '1 day before, 1h before', 'Appointment', 'High', 'Health']);
  const { tasks, choices } = await store.load();
  assert.equal(tasks[0]['Statut'], 'À faire');
  assert.equal(tasks[0]['Fréquence du rappel'], '1 jour avant, 1h avant');
  assert.equal(tasks[0]['Catégorie'], 'Santé');
  assert.deepEqual(choices['Statut'], BASE_CHOICES['Statut']);
  assert.deepEqual(choices['Assigné à'], ['Non assigné', 'Alex']);
});

test('feuille anglaise : modifier, récurrence et membres passent par la traduction', async () => {
  const { store, sheet } = await english();
  await store.create(draft({ 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire', 'Échéance': '2026-12-14 09:00' }));
  const { created } = await store.update('T-001', { 'Statut': 'Fait' });
  assert.equal(created['Statut'], 'À faire');
  assert.deepEqual(sheet().Tasks.slice(1).map((r) => [r[5], r[7]]), [['Done', 'Weekly'], ['To do', 'Weekly']]);
  assert.equal(sheet().Tasks[2][23], 'T-001');
  await store.saveMember({ from: 'Alex', to: 'Sam' });
  assert.equal(sheet().Tasks[1][3], 'Sam');
  assert.equal(sheet().Schema.find((r) => r[1] === 'Assigned to')[5], 'Unassigned, Sam');
});

test('feuille anglaise : une liste tapée à la main et un rappel maison sont compris', async () => {
  const { store, sheet } = await english();
  await store.create(draft());
  Object.assign(sheet().Tasks[1], { 11: '2 weeks before', 16: 'Garden' });   // saisis dans Google Sheets
  const { tasks } = await store.load();
  assert.equal(tasks[0]['Fréquence du rappel'], '2 semaines avant');
  assert.equal(tasks[0]['Catégorie'], 'Garden');
});

test('feuille française existante : rien ne change dans Google', async () => {
  const raw = memoryApi({ s1: tabs() });
  const store = createStore(sheetLanguage(raw), 's1', { email: 'alex@exemple.test', now: NOW });
  await store.create(draft());
  assert.deepEqual(Object.keys(raw.data.s1), [TASKS_TAB, SCHEMA_TAB]);
  assert.deepEqual(raw.data.s1[TASKS_TAB][0].slice(0, 21), COLUMNS);
  assert.equal(raw.data.s1[TASKS_TAB][1][5], 'À faire');
  assert.equal((await store.load()).tasks[0]['Catégorie'], 'Santé');
});

test('nouvelle feuille sans langue précisée : en français', async () => {
  const raw = memoryApi({});
  const id = await sheetLanguage(raw).create('ConsiderTaskDone', tabs());
  assert.deepEqual(Object.keys(raw.data[id]), [TASKS_TAB, SCHEMA_TAB]);
});

test('mauvaise feuille (ni « Tâches » ni « Tasks ») : un message clair', async () => {
  const api = sheetLanguage(memoryApi({ s1: { 'Feuille 1': [[]] } }));
  await assert.rejects(api.get('s1', `'${TASKS_TAB}'!A1:X`), /pas les bonnes colonnes/);
});

test('feuille anglaise : la liste des comptes garde les noms tels quels', async () => {
  const { store } = await english();
  await store.markAccount('Alex');
  await store.saveMember({ from: 'Alex', to: 'Sam' });
  assert.deepEqual((await store.load()).choices['Comptes'], ['Sam']);
});
