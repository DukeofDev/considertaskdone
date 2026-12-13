import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocal } from '../js/quick.js';
import { BASE_CHOICES } from '../js/schema.js';

const NOW = new Date(2026, 11, 12, 15, 0); // un samedi
const choices = { ...BASE_CHOICES, 'Assigné à': ['Non assigné', 'Éric', 'Marie-Ève', 'Sam'] };
const fr = (text) => parseLocal(text, { choices, now: NOW, lang: 'fr' });
const en = (text) => parseLocal(text, { choices, now: NOW, lang: 'en' });

test('phrase simple : titre et date, comme avant', () => {
  assert.deepEqual(fr('appeler le garage demain à 10h'), { 'Tâche': 'appeler le garage', 'Échéance': '2026-12-13 10:00' });
  assert.deepEqual(fr('acheter du pain'), { 'Tâche': 'acheter du pain' });
});

test('priorité', () => {
  assert.deepEqual(fr('payer Hydro demain, priorité haute'), { 'Tâche': 'payer Hydro', 'Échéance': '2026-12-13 09:00', 'Priorité': 'Haute', 'Catégorie': 'Finances' });
  assert.deepEqual(fr('urgent : appeler le garage'), { 'Tâche': 'appeler le garage', 'Priorité': 'Haute' });
  assert.equal(fr('ranger le garage, pas pressé')['Priorité'], 'Basse');
  assert.equal(fr('ranger le garage, pas pressé')['Tâche'], 'ranger le garage');
  assert.equal(fr('ce n\'est pas urgent de laver l\'auto')['Priorité'], 'Basse');
  // Le mot fait partie du titre : on le garde.
  assert.equal(fr('lire le document important du notaire')['Tâche'], 'lire le document important du notaire');
});

test('récurrence', () => {
  assert.deepEqual(fr('sortir les bacs tous les lundis à 19h'), { 'Tâche': 'sortir les bacs', 'Échéance': '2026-12-14 19:00', 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire' });
  assert.deepEqual(fr('arroser les plantes chaque semaine'), { 'Tâche': 'arroser les plantes', 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire' });
  assert.equal(fr('faire la litière à tous les jours')['Fréquence'], 'Quotidienne');
  assert.equal(fr('faire la litière à tous les jours')['Tâche'], 'faire la litière');
  assert.equal(fr('passer la balayeuse aux deux semaines')['Fréquence'], 'Toutes les 2 semaines');
  assert.equal(fr('changer le filtre chaque mois')['Fréquence'], 'Mensuelle');
  assert.equal(fr('ramonage tous les ans')['Fréquence'], 'Annuelle');
  assert.equal(fr('remettre le rapport mensuel')['Fréquence'], undefined);
});

test('rappel : « 1h avant » n\'est pas une heure', () => {
  assert.deepEqual(fr('rappelle-moi de sortir les vidanges demain à 8h, 1h avant'), {
    'Tâche': 'sortir les vidanges', 'Échéance': '2026-12-13 08:00', 'Rappel ?': 'Oui', 'Fréquence du rappel': '1h avant',
  });
  assert.equal(fr('dentiste lundi 14h, rappelle-moi la veille')['Fréquence du rappel'], '1 jour avant');
  assert.equal(fr('dentiste lundi 14h, rappelle-moi la veille')['Tâche'], 'dentiste');
  assert.equal(fr('réunion demain avec un rappel 15 minutes avant')['Fréquence du rappel'], '15 minutes avant');
  assert.equal(fr('rappelle-moi d\'appeler le notaire')['Rappel ?'], 'Oui');
  assert.equal(fr('rappelle-moi d\'appeler le notaire')['Tâche'], 'appeler le notaire');
  assert.equal(fr('rappeler le garage')['Rappel ?'], undefined);
});

test('membres : qui le fait, qui est concerné, avec ou sans accents', () => {
  assert.deepEqual(fr('Marie-Eve doit appeler l\'école demain'), { 'Tâche': 'appeler l\'école', 'Échéance': '2026-12-13 09:00', 'Assigné à': 'Marie-Ève', 'Catégorie': 'École' });
  assert.equal(fr('c\'est à Sam de faire le lavage')['Assigné à'], 'Sam');
  assert.equal(fr('c\'est à Sam de faire le lavage')['Tâche'], 'faire le lavage');
  const rdv = fr('rdv dentiste pour Sam avec Eric jeudi 9h');
  assert.equal(rdv['Participants'], 'Sam, Éric');
  assert.equal(rdv['Type'], 'Rendez-vous');
  assert.equal(rdv['Catégorie'], 'Santé');
  assert.equal(rdv['Assigné à'], undefined);
  assert.equal(fr('acheter un cadeau pour Samuel')['Participants'], undefined); // Samuel n'est pas Sam
});

test('en anglais', () => {
  assert.deepEqual(en('remind me to take out the bins every Monday at 7pm, 1 hour before'), {
    'Tâche': 'take out the bins', 'Échéance': '2026-12-14 19:00', 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire',
    'Rappel ?': 'Oui', 'Fréquence du rappel': '1h avant',
  });
  assert.deepEqual(en('Sam has to pay the phone bill tomorrow, high priority'), {
    'Tâche': 'pay the phone bill', 'Échéance': '2026-12-13 09:00', 'Assigné à': 'Sam', 'Priorité': 'Haute', 'Catégorie': 'Finances',
  });
  assert.equal(en('dentist appointment for Sam Friday, remind me the day before')['Participants'], 'Sam');
  assert.equal(en('wash the car, no rush')['Priorité'], 'Basse');
  assert.equal(en('water plants every other week')['Fréquence'], 'Toutes les 2 semaines');
  assert.equal(en('send the weekly report')['Fréquence'], undefined);
});

test('une liste personnalisée dans la feuille est respectée', () => {
  const out = parseLocal('dentiste demain, priorité haute', { choices: { ...choices, 'Catégorie': ['Chalet'] }, now: NOW, lang: 'fr' });
  assert.equal(out['Catégorie'], undefined);
  assert.equal(out['Priorité'], 'Haute');
});

test('rien qu\'un mot-clé : le texte reste le titre', () => {
  assert.equal(fr('urgent')['Tâche'], 'urgent');
});
