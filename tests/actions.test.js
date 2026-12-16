import test from 'node:test';
import assert from 'node:assert/strict';
import { swipeActions, changesFor, validate, defaults, REMEMBERED, canToggle } from '../js/actions.js';
import { rowToTask } from '../js/schema.js';

const NOW = new Date(2026, 11, 12, 15, 0);
const task = (o) => ({ ...rowToTask(['T-001', 'x']), 'Statut': 'À faire', 'Type': 'Tâche', ...o });

test('gestes selon l\'assignation', () => {
  assert.deepEqual(swipeActions(task({ 'Assigné à': 'Alex' }), 'Alex'), { left: 'done', right: 'postpone' });
  assert.deepEqual(swipeActions(task({ 'Assigné à': 'Non assigné' }), 'Alex'), { left: 'claim', right: 'cancel' });
  assert.deepEqual(swipeActions(task({ 'Assigné à': 'Sam' }), 'Alex'), { left: null, right: null });
  assert.deepEqual(swipeActions(task({ 'Assigné à': 'Alex', 'Statut': 'Fait' }), 'Alex'), { left: null, right: null });
});

test('Fait remplit Terminé le', () => {
  assert.deepEqual(changesFor('done', task({ 'Assigné à': 'Alex' }), 'Alex', NOW), { 'Statut': 'Fait', 'Terminé le': '2026-12-12 15:00' });
});

test('Reporter : demain à la même heure, 9 h sans échéance', () => {
  assert.deepEqual(changesFor('postpone', task({ 'Échéance': '2026-12-01 14:30' }), 'Alex', NOW), { 'Échéance': '2026-12-13 14:30' });
  assert.deepEqual(changesFor('postpone', task(), 'Alex', NOW), { 'Échéance': '2026-12-13 09:00' });
});

test('Je m\'en occupe et supprimer (Annulé, jamais de ligne effacée)', () => {
  assert.deepEqual(changesFor('claim', task(), 'Alex', NOW), { 'Assigné à': 'Alex' });
  assert.deepEqual(changesFor('cancel', task(), 'Alex', NOW), { 'Statut': 'Annulé' });
});

test('décocher rouvre la tâche', () => {
  assert.deepEqual(changesFor('reopen', task({ 'Statut': 'Fait' }), 'Alex', NOW), { 'Statut': 'À faire', 'Terminé le': '' });
});

test('un rendez-vous est toujours assigné', () => {
  assert.equal(validate(task({ 'Type': 'Rendez-vous', 'Assigné à': 'Non assigné' }), 'Alex')['Assigné à'], 'Alex');
  assert.equal(validate(task({ 'Assigné à': '' }), 'Alex')['Assigné à'], 'Non assigné');
});

test('récurrence et rappel vides quand désactivés, Terminé le suit le statut', () => {
  const t = validate(task({ 'Récurrente ?': 'Non', 'Fréquence': 'Mensuelle', 'Rappel ?': 'Non', 'Fréquence du rappel': '1 jour avant' }), 'Alex', NOW);
  assert.equal(t['Fréquence'], '');
  assert.equal(t['Fréquence du rappel'], '');
  assert.equal(validate(task({ 'Statut': 'Fait' }), 'Alex', NOW)['Terminé le'], '2026-12-12 15:00');
});

test('défauts du formulaire, derniers choix mémorisés', () => {
  const d = defaults('Alex', {});
  assert.equal(d['Assigné à'], 'Alex');
  assert.equal(d['Priorité'], 'Moyenne');
  assert.equal(d['Type'], 'Tâche');
  assert.equal(d['Rappel ?'], 'Oui');
  // Un ancien « Non » mémorisé sur l'appareil ne doit pas éteindre les rappels suivants.
  assert.equal(defaults('Alex', { 'Rappel ?': 'Non' })['Rappel ?'], 'Oui');
  assert.ok(!REMEMBERED.includes('Rappel ?'));
  assert.equal(defaults('Alex', { 'Priorité': 'Haute', 'Tâche': 'non' })['Priorité'], 'Haute');
  assert.equal(defaults('Alex', { 'Tâche': 'non' })['Tâche'], '');
});

test('cocher : la sienne, une libre, ou celle d\'un membre sans compte', () => {
  const accounts = ['Alex', 'Sam'];
  assert.equal(canToggle({ 'Assigné à': 'Alex' }, 'Alex', accounts), true);
  assert.equal(canToggle({ 'Assigné à': 'Sam' }, 'Alex', accounts), false);
  assert.equal(canToggle({ 'Assigné à': 'Noa' }, 'Alex', accounts), true);
  assert.equal(canToggle({ 'Assigné à': '' }, 'Alex', accounts), true);
  assert.equal(canToggle({ 'Assigné à': 'Non assigné' }, 'Alex', accounts), true);
  assert.equal(canToggle({ 'Assigné à': 'Sam' }, 'Alex'), true);
});

test('cocher une tâche libre l\'assigne à la personne', () => {
  assert.equal(changesFor('done', task({ 'Assigné à': 'Non assigné' }), 'Alex', NOW)['Assigné à'], 'Alex');
  assert.equal('Assigné à' in changesFor('done', task({ 'Assigné à': 'Noa' }), 'Alex', NOW), false);
});

test('décocher une tâche qui était libre la remet à personne ; une tâche déjà à moi le reste', () => {
  const libre = task({ 'Assigné à': 'Non assigné' });
  const faite = { ...libre, ...changesFor('done', libre, 'Alex', NOW) };
  assert.equal(faite['Assigné à'], 'Alex');
  const rouverte = { ...faite, ...changesFor('reopen', faite, 'Alex', NOW) };
  assert.equal(rouverte['Assigné à'], 'Non assigné');
  assert.equal(rouverte.takenBy, '');

  const mienne = task({ 'Assigné à': 'Alex' });
  const cochee = { ...mienne, ...changesFor('done', mienne, 'Alex', NOW) };
  assert.equal({ ...cochee, ...changesFor('reopen', cochee, 'Alex', NOW) }['Assigné à'], 'Alex');
});

test('décocher : réassignée entre-temps, la tâche garde son nouveau nom', () => {
  const t = task({ 'Statut': 'Fait', 'Assigné à': 'Sam', takenBy: 'Alex' });
  assert.deepEqual(changesFor('reopen', t, 'Alex', NOW), { 'Statut': 'À faire', 'Terminé le': '', takenBy: '' });
});

test('cocher une tâche assignée efface une vieille marque de prise', () => {
  const t = task({ 'Assigné à': 'Alex', takenBy: 'Alex' });
  assert.equal(changesFor('done', t, 'Alex', NOW).takenBy, '');
});
