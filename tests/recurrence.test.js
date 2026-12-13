import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/store.js';
import { memoryApi } from '../js/memory.js';
import { nextOccurrence } from '../js/dates.js';
import { templateSheets, rowToTask } from '../js/schema.js';

const NOW = () => new Date(2026, 11, 15, 20, 0); // mardi soir, la tâche du lundi est en retard
function setup() {
  const t = templateSheets('Alex');
  const api = memoryApi({ s1: { 'Tâches': t.tasks, 'Schéma': t.schema } });
  const store = (email = 'alex@exemple.test') => createStore(api, 's1', { email, now: NOW });
  const rows = () => api.data.s1['Tâches'].slice(1).filter((r) => r[1]);
  return { api, store, rows };
}
const weekly = (o = {}) => ({
  ...rowToTask([]), 'Tâche': 'Sortir les bacs', 'Description': 'Bleu et noir', 'Assigné à': 'Alex', 'Statut': 'À faire', 'Créé par': 'Alex',
  'Type': 'Tâche', 'Lieu': 'Maison', 'Priorité': 'Haute', 'Durée estimée (min)': '15', 'Catégorie': 'Maison', 'Rappel ?': 'Oui',
  'Fréquence du rappel': '1 jour avant', 'Participants': 'Sam', 'Lien': 'https://exemple.test',
  'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire', 'Échéance': '2026-12-14 09:00', ...o,
});
const done = { 'Statut': 'Fait', 'Terminé le': '2026-12-15 20:00' };

test('les cinq fréquences, heure conservée', () => {
  const next = (f) => nextOccurrence('2026-12-14 09:00', f);
  assert.equal(next('Quotidienne'), '2026-12-15 09:00');
  assert.equal(next('Hebdomadaire'), '2026-12-21 09:00');
  assert.equal(next('Toutes les 2 semaines'), '2026-12-28 09:00');
  assert.equal(next('Mensuelle'), '2027-01-14 09:00');
  assert.equal(next('Annuelle'), '2027-12-14 09:00');
});

test('fins de mois : on reste dans le mois visé', () => {
  assert.equal(nextOccurrence('2027-01-31 08:00', 'Mensuelle'), '2027-02-28 08:00');
  assert.equal(nextOccurrence('2028-02-29 08:00', 'Annuelle'), '2029-02-28 08:00');
  assert.equal(nextOccurrence('', 'Hebdomadaire'), '');
  assert.equal(nextOccurrence('2026-12-14 09:00', ''), '');
});

test('exemple d\'Eric : lundi 9 h terminée le mardi donne lundi suivant 9 h', async () => {
  const { store, rows } = setup();
  const s = store();
  await s.create(weekly());
  const { created } = await s.update('T-001', done);
  assert.equal(created['Échéance'], '2026-12-21 09:00');
  assert.equal(rows().length, 2);
  const [old, next] = [rows().find((r) => r[0] === 'T-001'), rows().find((r) => r[0] === 'T-002')];
  assert.equal(old[5], 'Fait');
  assert.equal(next[5], 'À faire');
  assert.equal(next[17], '');
  for (const i of [1, 2, 3, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 18, 19, 20]) assert.equal(next[i], old[i], `colonne ${i}`);
  assert.equal(next[23], 'T-001');
});

test('fin de récurrence : le jour même passe, au-delà rien', async () => {
  for (const [end, count] of [['2026-12-21', 2], ['2026-12-20', 1]]) {
    const { store, rows } = setup();
    const s = store();
    await s.create(weekly({ 'Fin de récurrence': end }));
    await s.update('T-001', done);
    assert.equal(rows().length, count, end);
  }
});

test('cocher, décocher, recocher : un seul nouvel exemplaire, même modifié ou supprimé', async () => {
  const { store, rows } = setup();
  const s = store();
  await s.create(weekly());
  await s.update('T-001', done);
  await s.update('T-001', { 'Statut': 'À faire', 'Terminé le': '' });
  await s.update('T-002', { 'Tâche': 'Renommée', 'Échéance': '2026-12-22 10:00' });
  assert.equal((await store('sam@exemple.test').update('T-001', done)).created, null);
  assert.equal(rows().length, 2);
});

test('déjà « Fait » : modifier de nouveau ne crée rien', async () => {
  const { store, rows } = setup();
  const s = store();
  await s.create(weekly({ 'Statut': 'Fait' }));
  await s.update('T-001', done);
  assert.equal(rows().length, 1);
});

test('tâche non récurrente ou sans échéance : rien de créé', async () => {
  for (const o of [{ 'Récurrente ?': 'Non' }, { 'Échéance': '' }]) {
    const { store, rows } = setup();
    const s = store();
    await s.create(weekly(o));
    await s.update('T-001', done);
    assert.equal(rows().length, 1);
  }
});

test('deux appareils cochent en même temps : une seule occurrence reste active', async () => {
  const { store, rows } = setup();
  await store().create(weekly());
  await Promise.all([store().update('T-001', done), store('sam@exemple.test').update('T-001', done)]);
  const active = rows().filter((r) => r[23] === 'T-001' && r[5] === 'À faire');
  assert.equal(active.length, 1);
  assert.equal(new Set(rows().map((r) => r[0])).size, rows().length);
});

test('feuille avec des formules préremplies en colonne A : la ligne va après la dernière tâche', async () => {
  const { api, store } = setup();
  const s = store();
  await s.create(weekly({ 'Récurrente ?': 'Non' }));
  const tab = api.data.s1['Tâches'];
  for (let i = 0; i < 20; i++) tab.push(['']); // lignes à formule : affichées vides
  const task = await s.create(weekly({ 'Tâche': 'deux' }));
  assert.equal(task.ID, 'T-002');
  assert.equal(tab[2][1], 'deux');
  assert.equal(tab.length, 23);
});
