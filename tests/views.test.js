import test from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../js/views.js';
import { rowToTask } from '../js/schema.js';

const NOW = new Date(2026, 11, 12, 15, 0);
let n = 0;
const task = (o) => ({ ...rowToTask([`T-${++n}`, `tâche ${n}`]), 'Statut': 'À faire', 'Type': 'Tâche', 'Assigné à': 'Alex', 'Priorité': 'Moyenne', ...o });

test('accueil : mes tâches, rendez-vous, en retard, non assigné', () => {
  const list = [
    task({ 'Tâche': 'mienne' }),
    task({ 'Tâche': 'retard', 'Échéance': '2026-12-12 09:00' }),
    task({ 'Tâche': 'libre', 'Assigné à': 'Non assigné' }),
    task({ 'Tâche': 'autre', 'Assigné à': 'Sam' }),
    task({ 'Tâche': 'rdv invité', 'Type': 'Rendez-vous', 'Assigné à': 'Sam', 'Participants': 'Alex, Zoé' }),
    task({ 'Tâche': 'faite', 'Statut': 'Fait' }),
    task({ 'Tâche': 'annulée', 'Statut': 'Annulé' }),
  ];
  const h = V.home(list, 'Alex', NOW);
  const names = (a) => a.map((t) => t['Tâche']);
  assert.deepEqual(names(h.overdue), ['retard']);
  assert.deepEqual(names(h.tasks), ['mienne']);
  assert.deepEqual(names(h.appointments), ['rdv invité']);
  assert.deepEqual(names(h.unassigned), ['libre']);
});

test('jour du calendrier : tout le monde, sans les annulées, par heure', () => {
  const list = [
    task({ 'Tâche': 'b', 'Échéance': '2026-12-13 10:00', 'Assigné à': 'Sam' }),
    task({ 'Tâche': 'a', 'Échéance': '2026-12-13 07:00' }),
    task({ 'Tâche': 'c', 'Échéance': '2026-12-13 08:00', 'Statut': 'Annulé' }),
  ];
  assert.deepEqual(V.onDay(list, '2026-12-13').map((t) => t['Tâche']), ['a', 'b']);
});

test('filtre, Terminées cachées par défaut, Annulé jamais montré', () => {
  const list = [task({ 'Assigné à': 'Sam' }), task({ 'Statut': 'Fait' }), task({ 'Statut': 'Annulé' }), task()];
  assert.equal(V.filter(list, {}).length, 2);
  assert.equal(V.filter(list, { showDone: true }).length, 3);
  assert.equal(V.filter(list, { person: 'Sam' }).length, 1);
});

test('tri par échéance (vides à la fin), priorité, personne, catégorie', () => {
  const list = [
    task({ 'Tâche': 'sans', 'Priorité': 'Haute', 'Assigné à': 'Sam', 'Catégorie': 'B' }),
    task({ 'Tâche': 'tard', 'Échéance': '2027-01-01 09:00', 'Priorité': 'Basse', 'Catégorie': 'A' }),
    task({ 'Tâche': 'tôt', 'Échéance': '2026-12-13 09:00', 'Catégorie': 'C' }),
  ];
  const by = (k) => V.sort(list, k).map((t) => t['Tâche']);
  assert.deepEqual(by('due'), ['tôt', 'tard', 'sans']);
  assert.deepEqual(by('priority'), ['sans', 'tôt', 'tard']);
  assert.deepEqual(by('person'), ['tôt', 'tard', 'sans']);
  assert.deepEqual(by('category'), ['tard', 'sans', 'tôt']);
});

test('pagination par 10', () => {
  const list = Array.from({ length: 23 }, () => task());
  assert.equal(V.paginate(list, 1).items.length, 10);
  assert.deepEqual([V.paginate(list, 3).items.length, V.paginate(list, 3).pages], [3, 3]);
  assert.equal(V.paginate(list, 9).page, 3);
  assert.equal(V.paginate([], 1).pages, 1);
});

test('recherche sans accents dans tous les champs', () => {
  const list = [task({ 'Lieu': 'Clinique Santé' }), task()];
  assert.equal(V.search(list, 'sante').length, 1);
  assert.equal(V.search(list, '').length, 0);
});

test('accueil : les tâches cochées aujourd\'hui restent visibles', () => {
  const now = new Date(2026, 11, 13, 12, 0);
  const t = (id, done, who = 'Alex', status = 'Fait') => ({ 'ID': id, 'Statut': status, 'Terminé le': done, 'Assigné à': who, 'Type': 'Tâche', 'Participants': '', 'Échéance': '' });
  const view = V.home([t('a', '2026-12-13 08:00'), t('b', '2026-12-13 11:00'), t('c', '2026-12-12 23:00'), t('d', '2026-12-13 09:00', 'Sam'), t('e', '', 'Alex', 'À faire')], 'Alex', now);
  assert.deepEqual(view.done.map((x) => x['ID']), ['b', 'a']);
});

test('journée vidée : retards, jour et sans date comptent, pas demain', () => {
  const now = new Date(2026, 11, 15, 12, 0);
  const base = { 'Assigné à': 'Alex', 'Type': 'Tâche', 'Statut': 'À faire' };
  assert.equal(V.clearedDay([{ ...base, 'Échéance': '2026-12-16 09:00' }], 'Alex', now), true);
  for (const due of ['2026-12-14 09:00', '2026-12-15 18:00', '']) {
    assert.equal(V.clearedDay([{ ...base, 'Échéance': due }], 'Alex', now), false);
  }
});

test('journée vidée : ni les rendez-vous, ni les tâches faites, ni celles des autres ne comptent', () => {
  const now = new Date(2026, 11, 15, 12, 0);
  const base = { 'Assigné à': 'Alex', 'Type': 'Tâche', 'Statut': 'À faire', 'Échéance': '2026-12-15 18:00', 'Participants': '' };
  const rest = [{ ...base, 'Type': 'Rendez-vous' }, { ...base, 'Statut': 'Fait' }, { ...base, 'Assigné à': 'Sam' }, { ...base, 'Assigné à': 'Non assigné' }];
  assert.equal(V.clearedDay(rest, () => 'Alex', now), true);
});
