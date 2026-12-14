import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDue, hourOptions, spokenTime } from '../js/dates.js';
import { questions } from '../js/quick.js';
import { interpret } from '../js/gemini.js';
import { BASE_CHOICES } from '../js/schema.js';

const NOW = new Date(2026, 11, 12, 15, 0); // samedi 12 décembre 2026, 15 h
const fr = (text) => parseDue(text, NOW, 'fr');
const en = (text) => parseDue(text, NOW, 'en');

test('le moment de la journée s\'applique à l\'heure', () => {
  for (const [text, due, title] of [
    ['souper ce soir à 8h', '2026-12-12 20:00', 'souper'],
    ['souper à soir à 8 h', '2026-12-12 20:00', 'souper'],
    ['souper demain à 7 h du soir', '2026-12-13 19:00', 'souper'],
    ['appeler Sam demain soir à 8 h', '2026-12-13 20:00', 'appeler Sam'],
    ['dentiste lundi matin à 8h30', '2026-12-14 08:30', 'dentiste'],
    ['réunion demain à 3 h de l\'après-midi', '2026-12-13 15:00', 'réunion'],
    ['film demain à 8 h pm', '2026-12-13 20:00', 'film'],
    ['souper demain à 8 heures du soir', '2026-12-13 20:00', 'souper'],
    ['souper demain à 8 heures et demie', '2026-12-13 08:30', 'souper'],
    ['ménage demain après-midi', '2026-12-13 13:00', 'ménage'],
    ['ménage demain soir', '2026-12-13 19:00', 'ménage'],
  ]) assert.deepEqual(fr(text), { due, title }, text);
  for (const [text, due, title] of [
    ['supper tonight at 8', '2026-12-12 20:00', 'supper'],
    ['supper tomorrow at 7 in the evening', '2026-12-13 19:00', 'supper'],
    ['gym tomorrow morning at 8', '2026-12-13 08:00', 'gym'],
    ['gym tomorrow at 8 o\'clock', '2026-12-13 08:00', 'gym'],
  ]) assert.deepEqual(en(text), { due, title }, text);
});

test('une durée n\'est pas une heure', () => {
  assert.equal(fr('faire 2 heures de ménage').due, '');
});

test('heure floue : les deux choix, le plus plausible d\'abord', () => {
  // Plus tard aujourd'hui passe avant demain matin.
  assert.deepEqual(hourOptions('appeler Sam à 8 h', NOW, 'fr'), ['2026-12-12 20:00', '2026-12-13 08:00']);
  // Un autre jour : le matin pour 7 à 11, l'après-midi pour 1 à 6.
  assert.deepEqual(hourOptions('dentiste demain à 8h', NOW, 'fr'), ['2026-12-13 08:00', '2026-12-13 20:00']);
  assert.deepEqual(hourOptions('dentiste demain à 3h', NOW, 'fr'), ['2026-12-13 15:00', '2026-12-13 03:00']);
  assert.deepEqual(hourOptions('dentist tomorrow at 8', NOW, 'en'), ['2026-12-13 08:00', '2026-12-13 20:00']);
  // La date donnée par Gemini remplace celle lue sur l'appareil.
  assert.deepEqual(hourOptions('dentiste lundi à 8h', NOW, 'fr', '2026-12-21'), ['2026-12-21 08:00', '2026-12-21 20:00']);
});

test('heure claire : aucune question', () => {
  for (const text of ['à 20h', 'à 19 h 30', 'à 08h', 'à midi', 'à 12h', 'ce soir à 8h', 'à 8 h du matin', 'demain', 'acheter du lait']) {
    assert.equal(hourOptions(`appeler ${text}`, NOW, 'fr'), null, text);
  }
  for (const text of ['at 8pm', 'at 20:00', 'tonight at 8', 'at noon', 'tomorrow']) assert.equal(hourOptions(`call ${text}`, NOW, 'en'), null, text);
});

test('l\'heure en mots', () => {
  assert.equal(spokenTime('08:00', 'fr'), '8 h du matin');
  assert.equal(spokenTime('15:30', 'fr'), '3 h 30 de l\'après-midi');
  assert.equal(spokenTime('20:00', 'fr'), '8 h du soir');
  assert.equal(spokenTime('12:00', 'fr'), 'midi');
  assert.equal(spokenTime('00:15', 'fr'), '12 h 15 de la nuit');
  assert.equal(spokenTime('20:00', 'en'), '8:00 PM');
  assert.equal(spokenTime('00:15', 'en'), '12:15 AM');
});

const choices = { ...BASE_CHOICES, 'Assigné à': ['Non assigné', 'Sam'] };
const ask = (text) => questions(text, { choices, now: NOW, lang: 'fr' });

test('questions : heure, catégorie à deux sens, priorité au milieu de la phrase', () => {
  assert.deepEqual(ask('dentiste demain à 8h'), [{ field: 'Échéance', options: ['2026-12-13 08:00', '2026-12-13 20:00'] }]);
  assert.deepEqual(ask('payer la facture du dentiste'), [{ field: 'Catégorie', options: ['Santé', 'Finances'] }]);
  assert.deepEqual(ask('lire le document important du notaire'), [{ field: 'Priorité', options: ['Haute', ''] }]);
  assert.deepEqual(ask('urgent : appeler le garage'), []);
  assert.deepEqual(ask('acheter du pain'), []);
});

test('questions : « 1h avant » n\'est pas une heure floue', () => {
  assert.deepEqual(ask('rappelle-moi de sortir les bacs demain à 19h, 1h avant'), []);
});

test('avec Gemini : la question reste posée, avec sa date', async () => {
  const fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"Tâche":"Souper","Échéance":"2026-12-18 08:00"}' }] } }] }) });
  const r = await interpret('souper vendredi à 8h', { key: 'k', choices, now: NOW, fetch });
  assert.deepEqual(r.questions, [{ field: 'Échéance', options: ['2026-12-18 08:00', '2026-12-18 20:00'] }]);
});

test('sans clé : la question accompagne les champs', async () => {
  const r = await interpret('dentiste demain à 8h', { key: '', choices, now: NOW });
  assert.equal(r.questions.length, 1);
});
