import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDue, formatDateTime, addDays, weekDays } from '../js/dates.js';

const NOW = new Date(2026, 11, 12, 15, 0); // samedi 12 décembre 2026, 15 h

const cases = [
  ['appeler le garage demain à 10h', '2026-12-13 10:00', 'appeler le garage'],
  ['Appeler le garage demain 10 h 30', '2026-12-13 10:30', 'Appeler le garage'],
  ['payer la taxe aujourd\'hui', '2026-12-12 17:00', 'payer la taxe'],
  ['ménage après-demain', '2026-12-14 09:00', 'ménage'],
  ['relancer dans 3 jours', '2026-12-15 09:00', 'relancer'],
  ['relancer dans deux semaines', '2026-12-26 09:00', 'relancer'],
  ['dentiste le 14 décembre à 14:00', '2026-12-14 14:00', 'dentiste'],
  ['dîner le 2 janvier à midi', '2027-01-02 12:00', 'dîner'],
  ['examen 11 février 2027 à 14 h 30', '2027-02-11 14:30', 'examen'],
  ['réunion lundi à 8h', '2026-12-14 08:00', 'réunion'],
  ['réunion samedi prochain', '2026-12-19 09:00', 'réunion'],
  ['sortir le bac ce soir', '2026-12-12 19:00', 'sortir le bac'],
  ['appeler à 9h', '2026-12-13 09:00', 'appeler'],
  ['appeler à 16h', '2026-12-12 16:00', 'appeler'],
  ['rendre le livre le 2027-03-01', '2027-03-01 09:00', 'rendre le livre'],
];
for (const [text, due, title] of cases) {
  test(`échéance : ${text}`, () => {
    assert.deepEqual(parseDue(text, NOW), { due, title });
  });
}

test('aucune date : échéance vide, titre intact', () => {
  assert.deepEqual(parseDue('acheter du lait 2%', NOW), { due: '', title: 'acheter du lait 2%' });
});

test('une date impossible n\'est pas inventée', () => {
  assert.equal(parseDue('fête le 31 février', NOW).due, '');
});

test('formatage et arithmétique de dates', () => {
  assert.equal(formatDateTime(NOW), '2026-12-12 15:00');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(weekDays('2026-12-12'), ['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']);
});
