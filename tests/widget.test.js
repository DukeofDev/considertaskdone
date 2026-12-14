import test from 'node:test';
import assert from 'node:assert/strict';
import { widgetState } from '../js/widget.js';
import { rowToTask } from '../js/schema.js';

const NOW = new Date(2026, 11, 13, 14, 5);
let n = 0;
const task = (over) => ({ ...rowToTask([]), 'ID': `T-${++n}`, 'Tâche': `tâche ${n}`, 'Statut': 'À faire', 'Type': 'Tâche', 'Assigné à': 'Alex', ...over });
const ids = (state) => state.items.map((i) => i.id);

test('retards à moi ou sans personne, puis aujourd\'hui et les jours à venir, dans l\'ordre', () => {
  const later = task({ 'Échéance': '2026-12-15 09:00' });
  const today = task({ 'Échéance': '2026-12-13 18:00', 'Assigné à': 'Sam' });
  const mineLate = task({ 'Échéance': '2026-12-11 17:00' });
  const freeLate = task({ 'Échéance': '2026-12-12 08:00', 'Assigné à': 'Non assigné' });
  const otherLate = task({ 'Échéance': '2026-12-10 08:00', 'Assigné à': 'Sam' });
  const state = widgetState([later, today, mineLate, freeLate, otherLate], { me: 'Alex', now: NOW });
  assert.deepEqual(ids(state), [mineLate.ID, freeLate.ID, today.ID, later.ID]);
  assert.deepEqual(state.items[2], { id: today.ID, title: today['Tâche'], date: '2026-12-13', time: '18:00', who: 'Sam', mine: false, act: '' });
});

test('« qui » et « mine » : seul ce qui me regarde restera affiché une fois en retard', () => {
  const mine = task({ 'Échéance': '2026-12-13 18:00' });
  const sams = task({ 'Échéance': '2026-12-13 19:00', 'Assigné à': 'Sam' });
  const [a, b] = widgetState([mine, sams], { me: 'Alex', now: NOW }).items;
  assert.deepEqual([a.who, a.mine], ['', true]);
  assert.deepEqual([b.who, b.mine], ['Sam', false]);
});

test('ni terminées, ni annulées, ni sans date, ni à plus d\'un mois', () => {
  const state = widgetState([
    task({ 'Échéance': '2026-12-13 10:00', 'Statut': 'Fait', 'Terminé le': '2026-12-12 09:00' }), task({ 'Échéance': '2026-12-13 10:00', 'Statut': 'Annulé' }),
    task({}), task({ 'Échéance': '2027-02-01 10:00' }),
  ], { me: 'Alex', now: NOW });
  assert.deepEqual(state.items, []);
});

test('libellés dans la langue de l\'appli et heure de la mise à jour', () => {
  const state = widgetState([], { me: 'Alex', now: NOW });
  assert.deepEqual([state.updated, state.day], ['14:05', '2026-12-13']);
  assert.deepEqual(state.labels, { today: 'Aujourd\'hui', late: 'En retard', empty: 'Rien de prévu.', add: 'Ajouter une tâche', dictate: 'Dicter', updated: 'à jour à',
    undo: 'Fait · touche pour annuler', postpone: 'Reporter à demain', claim: 'Je m\'en occupe', postponed: 'Reportée à demain', refresh: 'Actualiser' });
});

test('jamais plus de 60 lignes', () => {
  const many = Array.from({ length: 90 }, () => task({ 'Échéance': '2026-12-13 10:00' }));
  assert.equal(widgetState(many, { me: 'Alex', now: NOW }).items.length, 60);
});

test('bouton de droite : demain pour les miennes, « je la prends » sans personne, rien pour les autres', () => {
  const at = { 'Échéance': '2026-12-13 18:00' };
  const state = widgetState([task(at), task({ ...at, 'Assigné à': 'Non assigné' }), task({ ...at, 'Assigné à': 'Sam' })], { me: 'Alex', now: NOW });
  assert.deepEqual(state.items.map((i) => i.act), ['postpone', 'claim', '']);
});

test('cochées aujourd\'hui : en bas, pour pouvoir annuler', () => {
  const done = task({ 'Échéance': '2026-12-13 08:00', 'Statut': 'Fait', 'Terminé le': '2026-12-13 09:30' });
  const open = task({ 'Échéance': '2026-12-13 18:00' });
  const sams = task({ 'Échéance': '2026-12-13 08:00', 'Statut': 'Fait', 'Terminé le': '2026-12-13 09:30', 'Assigné à': 'Sam' });
  const state = widgetState([done, open, sams], { me: 'Alex', now: NOW });
  assert.deepEqual(ids(state), [open.ID, done.ID]);
  assert.deepEqual([state.items[1].done, state.items[1].act], ['2026-12-13', '']);
});

test('la tâche d\'un autre cochée depuis ce widget reste en bas, sinon pas moyen d\'annuler', () => {
  const sams = task({ 'Échéance': '2026-12-13 08:00', 'Statut': 'Fait', 'Terminé le': '2026-12-13 09:30', 'Assigné à': 'Sam' });
  const [only] = widgetState([sams], { me: 'Alex', now: NOW, ticked: [sams.ID] }).items;
  assert.deepEqual([only.id, only.done, only.who], [sams.ID, '2026-12-13', 'Sam']);
});

test('tableau affiché et droit d\'écriture, pour agir sans ouvrir l\'appli', () => {
  const state = widgetState([], { me: 'Alex', now: NOW, board: 'feuille1', readOnly: true });
  assert.deepEqual([state.board, state.readOnly], ['feuille1', true]);
});
