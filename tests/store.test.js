import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';
import { memoryApi } from '../js/memory.js';
import { COLUMNS, templateSheets, rowToTask } from '../js/schema.js';

const NOW = () => new Date(2026, 11, 12, 15, 0);
function setup(extraHeaders) {
  const t = templateSheets('Alex');
  if (extraHeaders) t.tasks[0] = [...COLUMNS, ...extraHeaders];
  const api = memoryApi({ s1: { 'Tâches': t.tasks, 'Schéma': t.schema } });
  const store = (email = 'alex@exemple.test') => createStore(api, 's1', { email, now: NOW });
  return { api, store, tab: () => api.data.s1['Tâches'] };
}
const draft = (title) => ({ ...rowToTask([]), 'Tâche': title, 'Assigné à': 'Alex', 'Statut': 'À faire', 'Créé par': 'Alex' });

test('ajout : ID séquentiel, date de création et signature du compte', async () => {
  const { store, tab } = setup();
  const s = store();
  const a = await s.create(draft('un'));
  const b = await s.create(draft('deux'));
  assert.deepEqual([a.ID, b.ID], ['T-001', 'T-002']);
  assert.equal(a['Date de création'], '2026-12-12 15:00');
  assert.equal(tab()[1][21], 'alex@exemple.test');
  const { tasks, choices } = await s.load();
  assert.equal(tasks.length, 2);
  assert.deepEqual(choices['Assigné à'], ['Non assigné', 'Alex']);
});

test('deux personnes qui ajoutent en même temps n\'ont jamais le même ID', async () => {
  const { store, tab } = setup();
  await Promise.all([store().create(draft('a')), store('sam@exemple.test').create(draft('b')), store().create(draft('c'))]);
  const ids = tab().slice(1).map((r) => r[0]);
  assert.equal(new Set(ids).size, 3);
});

test('modification : par ID, seules les cellules changées, signée', async () => {
  const { store, tab } = setup();
  const s = store();
  await s.create(draft('un'));
  await s.create(draft('deux'));
  tab().splice(1, 0, ...tab().splice(2, 1)); // quelqu'un trie la feuille
  tab()[2][13] = 'Maison'; // modifié ailleurs pendant ce temps
  await store('sam@exemple.test').update('T-001', { 'Statut': 'Fait' });
  const row = tab().find((r) => r[0] === 'T-001');
  assert.equal(row[5], 'Fait');
  assert.equal(row[13], 'Maison');
  assert.equal(row[22], 'sam@exemple.test · 2026-12-12 15:00');
  assert.equal(tab().find((r) => r[0] === 'T-002')[5], 'À faire');
});

test('les écritures d\'un même appareil se suivent dans l\'ordre', async () => {
  const { store, tab } = setup();
  const s = store();
  await s.create(draft('un'));
  await Promise.all([s.update('T-001', { 'Statut': 'Fait' }), s.update('T-001', { 'Statut': 'À faire' })]);
  assert.equal(tab()[1][5], 'À faire');
});

test('une écriture en échec ne bloque pas les suivantes', async () => {
  const { store } = setup();
  const s = store();
  await assert.rejects(s.update('T-404', { 'Statut': 'Fait' }), /introuvable/);
  assert.equal((await s.create(draft('ok'))).ID, 'T-001');
});

test('feuille existante à 21 colonnes : en-têtes de signature ajoutés après', async () => {
  const { store, tab } = setup([]);
  await store().create(draft('un'));
  assert.deepEqual(tab()[0].slice(21), ['Créé par (compte)', 'Modifié par (compte)', 'Suite de (récurrence)', 'Prise en cochant']);
  assert.deepEqual(tab()[0].slice(0, 21), COLUMNS);
});

test('colonnes V et W déjà occupées : on n\'y touche pas', async () => {
  const { store, tab } = setup(['Mes notes', '']);
  const s = store();
  await s.create(draft('un'));
  await s.update('T-001', { 'Statut': 'Fait' });
  assert.deepEqual(tab()[0].slice(21), ['Mes notes', '', 'Suite de (récurrence)', 'Prise en cochant']); // X et Y étaient libres
  assert.equal(tab()[1][21] ?? '', '');
  assert.equal(tab()[1][22] ?? '', '');
});

test('une feuille au mauvais format est refusée avant toute écriture', async () => {
  const api = memoryApi({ s2: { 'Tâches': [['Nom', 'Prix']] } });
  const s = createStore(api, 's2', { email: 'a@exemple.test', now: NOW });
  await assert.rejects(s.load(), /colonnes/);
  await assert.rejects(s.create(draft('x')), /colonnes/);
  assert.equal(api.data.s2['Tâches'].length, 1);
});

test('une nouvelle personne est ajoutée à la liste « Assigné à » du Schéma, une seule fois', async () => {
  const { store } = setup();
  const s = store('sam@exemple.test');
  await s.addPerson('Sam');
  await s.addPerson('Sam');
  assert.deepEqual((await s.load()).choices['Assigné à'], ['Non assigné', 'Alex', 'Sam']);
});

test('comptes : marqués une fois, suivent le renommage et la suppression', async () => {
  const { store, api } = setup();
  const s = store();
  await s.saveMember({ to: 'Sam' });
  await s.markAccount('Sam');
  await s.markAccount('Sam');
  assert.deepEqual((await s.load()).choices['Comptes'], ['Sam']);
  await s.saveMember({ from: 'Sam', to: 'Samuel' });
  assert.deepEqual((await s.load()).choices['Comptes'], ['Samuel']);
  await s.saveMember({ from: 'Samuel' });
  assert.deepEqual((await s.load()).choices['Comptes'], []);
  assert.equal(api.data.s1['Schéma'].filter((r) => r[1] === 'Comptes').length, 1);
});

const weekly = { ...draft('bacs'), 'Assigné à': 'Non assigné', 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire', 'Échéance': '2026-12-12 18:00' };
const checked = { 'Statut': 'Fait', 'Terminé le': '2026-12-12 15:00', 'Assigné à': 'Alex' };

test('récurrente libre cochée : la suivante reste libre', async () => {
  const s = setup().store();
  const a = await s.create(weekly);
  const { created } = await s.update(a.ID, checked);
  assert.equal(created['Assigné à'], 'Non assigné');
});

test('récurrente libre cochée, reprise après une réponse perdue : la suivante reste libre', async () => {
  const s = setup().store();
  const a = await s.create({ ...weekly, 'Statut': 'Fait', 'Assigné à': 'Alex' }); // le premier envoi a déjà écrit la ligne
  const { created } = await s.update(a.ID, checked, { retry: true });
  assert.equal(created['Assigné à'], 'Non assigné');
});

test('récurrente réassignée et cochée en une modification, envoyée plus tard : la suivante suit le nouveau nom', async () => {
  const s = setup().store();
  const a = await s.create({ ...weekly, 'Assigné à': 'Alex' });
  const { created } = await s.update(a.ID, { ...checked, 'Assigné à': 'Noa' }, { retry: true }); // hors ligne : envoi repris
  assert.equal(created['Assigné à'], 'Noa');
});

test('récurrente à moi cochée : la suivante reste à moi', async () => {
  const s = setup().store();
  const a = await s.create({ ...weekly, 'Assigné à': 'Alex' });
  const { created } = await s.update(a.ID, { 'Statut': 'Fait', 'Terminé le': '2026-12-12 15:00' });
  assert.equal(created['Assigné à'], 'Alex');
});

test('prise en cochant : notée en colonne Y, relue par un autre appareil, effacée au décochage', async () => {
  const { store, tab } = setup();
  const s = store();
  await s.create({ ...draft('libre'), 'Assigné à': 'Non assigné' });
  await s.update('T-001', { 'Statut': 'Fait', 'Assigné à': 'Alex', takenBy: 'Alex' });
  assert.equal(tab()[0][24], 'Prise en cochant');
  assert.equal(tab()[1][24], 'Alex');
  const [seen] = (await store('sam@exemple.test').load()).tasks;
  assert.equal(seen.takenBy, 'Alex');
  await s.update('T-001', { 'Statut': 'À faire', 'Assigné à': 'Non assigné', takenBy: '' });
  assert.equal(tab()[1][24], '');
});

test('prise en cochant : renommer le membre suit, la colonne Y déjà occupée reste intacte', async () => {
  const { store, tab } = setup();
  const s = store();
  await s.create({ ...draft('libre'), 'Assigné à': 'Non assigné' });
  await s.update('T-001', { 'Statut': 'Fait', 'Assigné à': 'Alex', takenBy: 'Alex' });
  await s.saveMember({ from: 'Alex', to: 'Alexe' });
  assert.equal(tab()[1][24], 'Alexe');

  const own = setup(['', '', '', 'Mon budget']);
  const other = own.store();
  await other.create(draft('x'));
  own.tab()[1][24] = '45 $';
  await other.update('T-001', { 'Statut': 'Fait', takenBy: 'Alex' });
  assert.equal(own.tab()[0][24], 'Mon budget');
  assert.equal(own.tab()[1][24], '45 $');
  assert.equal((await other.load()).tasks[0].takenBy, '');
});

test('tâche récurrente prise en cochant : la suivante naît libre et sans marque', async () => {
  const { store, tab } = setup();
  const s = store();
  await s.create({ ...draft('bacs'), 'Assigné à': 'Non assigné', 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire', 'Échéance': '2026-12-12 18:00' });
  const { created } = await s.update('T-001', { 'Statut': 'Fait', 'Assigné à': 'Alex', takenBy: 'Alex' });
  assert.equal(created['Assigné à'], 'Non assigné');
  assert.equal(created.takenBy, '');
  assert.equal(tab().find((r) => r[0] === created.ID)[24] ?? '', '');
});
