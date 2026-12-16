import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/schema.js';

test('21 colonnes dans l\'ordre de la feuille', () => {
  assert.equal(S.COLUMNS.length, 21);
  assert.equal(S.COLUMNS[0], 'ID');
  assert.equal(S.COLUMNS[4], 'Échéance');
  assert.equal(S.COLUMNS[20], 'Fin de récurrence');
});

test('une ligne tronquée donne une tâche complète, l\'aller-retour la préserve', () => {
  const t = S.rowToTask(['T-001', 'Appeler']);
  assert.equal(t['Tâche'], 'Appeler');
  assert.equal(t['Lien'], '');
  assert.equal(S.taskToRow(t).length, 21);
  assert.equal(S.taskToRow(t)[1], 'Appeler');
});

test('les valeurs inconnues et les nombres sont conservés en texte', () => {
  const row = Array(21).fill(''); row[11] = '1 heure avant'; row[15] = 60;
  const t = S.rowToTask(row);
  assert.equal(t['Fréquence du rappel'], '1 heure avant');
  assert.equal(t['Durée estimée (min)'], '60');
});

test('le prochain ID suit le plus grand, même après un trou', () => {
  assert.equal(S.nextId([]), 'T-001');
  assert.equal(S.nextId(['ID', 'T-001', '', 'T-009', 'T-003']), 'T-010');
  assert.equal(S.nextId(['T-999']), 'T-1000');
});

test('les listes viennent de l\'onglet Schéma de la feuille', () => {
  const c = S.parseChoices([
    ['Table', 'Champ', '', '', '', 'Choix possibles'],
    ['Tâches', 'Assigné à', '', '', '', 'Non assigné, Sam, Alex'],
    ['Tâches', 'Priorité', '', '', '', 'Basse, Haute'],
  ]);
  assert.deepEqual(c['Assigné à'], ['Non assigné', 'Sam', 'Alex']);
  assert.deepEqual(c['Priorité'], ['Basse', 'Haute']);
  assert.deepEqual(c['Type'], ['Tâche', 'Rendez-vous']);
});

test('un nouveau tableau a ses deux onglets et le prénom dans la liste', () => {
  const t = S.templateSheets('Alex');
  assert.deepEqual(t.tasks[0].slice(0, 21), S.COLUMNS);
  assert.deepEqual(S.parseChoices(t.schema)['Assigné à'], ['Non assigné', 'Alex']);
});

test('le prénom Google est rapproché de la liste sans accents ni casse', () => {
  const names = ['Non assigné', 'Zoé-Anne', 'Alex'];
  assert.equal(S.matchName('zoe-anne', names), 'Zoé-Anne');
  assert.equal(S.matchName('Inconnu', names), null);
  assert.equal(S.matchName('', names), null);
});

test('liste des comptes lue dans l\'onglet Schéma', () => {
  assert.deepEqual(S.parseChoices([['Tâches', 'Comptes', '', '', '', 'Alex, Sam']])[S.ACCOUNTS], ['Alex', 'Sam']);
  assert.deepEqual(S.parseChoices([])[S.ACCOUNTS], []);
});
