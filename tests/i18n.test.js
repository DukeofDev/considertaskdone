import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { detectLang, getLang, setLang, t, label, fromLabel, fieldName, locale } from '../js/i18n.js';
import EN from '../js/en.js';
import { COLUMNS, BASE_CHOICES, rowToTask } from '../js/schema.js';
import { parseDue } from '../js/dates.js';
import { interpret } from '../js/gemini.js';
import { desiredEvents, MARKER } from '../js/mirror.js';
import { desiredAlarms } from '../js/alarms.js';
import { demoApi } from '../js/demo.js';
import { sort } from '../js/views.js';
import { changeMembers } from '../js/members.js';
import { THEMES } from '../js/themes.js';
import { CHEERS } from '../js/effects.js';

const NOW = new Date(2026, 11, 12, 15, 0); // un samedi
const inEnglish = (fn) => async () => { setLang('en'); try { await fn(); } finally { setLang('fr'); } };
const task = (over) => ({ ...rowToTask([]), 'ID': 'T-001', 'Tâche': 'Garage', 'Assigné à': 'Alex', 'Statut': 'À faire', 'Échéance': '2026-12-13 10:00', 'Rappel ?': 'Oui', ...over });

test('langue : le choix gardé d\'abord, sinon celle de l\'appareil, sinon l\'anglais', () => {
  assert.equal(detectLang('fr', ['en-US']), 'fr');
  assert.equal(detectLang('en', ['fr-CA']), 'en');
  assert.equal(detectLang(null, ['fr-CA', 'en']), 'fr');
  assert.equal(detectLang(null, ['es-MX', 'en-US', 'fr']), 'en');
  assert.equal(detectLang(null, ['de-DE']), 'en');
  assert.equal(detectLang(null, []), 'fr');
  assert.equal(getLang(), 'fr'); // hors navigateur
});

test('textes : le français est la clé ; l\'anglais vient du catalogue', () => {
  assert.equal(t('Connecté : {email}', { email: 'a@b.c' }), 'Connecté : a@b.c');
  assert.equal(locale(), 'fr-CA');
  setLang('en');
  assert.equal(t('Connecté : {email}', { email: 'a@b.c' }), 'Signed in: a@b.c');
  assert.equal(t('Fermer'), 'Close');
  assert.equal(locale(), 'en-CA');
  setLang('fr');
});

test('champs et listes : affichés dans la langue, gardés en français', inEnglish(() => {
  assert.equal(fieldName('Échéance'), 'Due');
  assert.equal(label('Statut', 'À faire'), 'To do');
  assert.equal(label('Fréquence du rappel', '1 jour avant, 1h avant'), '1 day before, 1h before');
  assert.equal(label('Catégorie', 'Jardin'), 'Jardin');
  assert.equal(label('Tâche', 'Maison'), 'Maison'); // texte libre : jamais traduit
  assert.equal(fromLabel('Lieu', 'Home'), 'Maison');
  assert.equal(fromLabel('Lieu', 'Cabin'), 'Cabin');
}));

test('en français, rien n\'est traduit', () => {
  assert.equal(fieldName('Échéance'), 'Échéance');
  assert.equal(label('Statut', 'À faire'), 'À faire');
  assert.equal(fromLabel('Lieu', 'Home'), 'Home');
});

test('chaque texte du code a sa version anglaise', () => {
  const dir = new URL('../js/', import.meta.url);
  const keys = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'en.js').flatMap((f) =>
    [...readFileSync(new URL(f, dir), 'utf8').matchAll(/(?<![\w.])t\(\s*'((?:\\.|[^'\\])*)'/g)].map((m) => m[1].replace(/\\(.)/g, '$1')));
  assert.ok(keys.length > 100, `seulement ${keys.length} textes trouvés`);
  assert.deepEqual([...new Set(keys)].filter((k) => !(k in EN)), []);
  assert.deepEqual([...THEMES.map((x) => x.name), ...CHEERS].filter((n) => !(n in EN)), []);
  // Les mêmes variables {…} des deux côtés.
  const vars = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  assert.deepEqual(Object.entries(EN).filter(([fr, en]) => vars(fr) !== vars(en)), []);
});

test('dates dictées en anglais', () => {
  const due = (text) => parseDue(text, NOW, 'en');
  assert.deepEqual(due('call the garage tomorrow at 10'), { due: '2026-12-13 10:00', title: 'call the garage' });
  assert.deepEqual(due('call mom tomorrow at 10:30 pm'), { due: '2026-12-13 22:30', title: 'call mom' });
  assert.deepEqual(due('dentist next Monday 2pm'), { due: '2026-12-14 14:00', title: 'dentist' });
  assert.deepEqual(due('pay the bill on March 3'), { due: '2027-03-03 09:00', title: 'pay the bill' });
  assert.deepEqual(due('pay the bill on the 3rd of March'), { due: '2027-03-03 09:00', title: 'pay the bill' });
  assert.deepEqual(due('water the plants in two weeks'), { due: '2026-12-26 09:00', title: 'water the plants' });
  assert.deepEqual(due('take out the bins tonight'), { due: '2026-12-12 19:00', title: 'take out the bins' });
  assert.deepEqual(due('groceries today'), { due: '2026-12-12 17:00', title: 'groceries' });
  assert.deepEqual(due('send the report the day after tomorrow'), { due: '2026-12-14 09:00', title: 'send the report' });
  assert.deepEqual(due('lunch with Sam at noon'), { due: '2026-12-13 12:00', title: 'lunch with Sam' });
  assert.deepEqual(due('buy 2 tickets'), { due: '', title: 'buy 2 tickets' });
});

test('dictée en anglais : Gemini le sait, les valeurs de liste restent celles de la feuille', inEnglish(async () => {
  let body;
  const fetch = async (url, options) => {
    body = JSON.parse(options.body);
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"Tâche":"Buy milk","Priorité":"Haute"}' }] } }] }) };
  };
  const { fields } = await interpret('buy milk, urgent', { key: 'k', choices: BASE_CHOICES, now: NOW, fetch });
  const prompt = body.contents[0].parts[0].text;
  assert.match(prompt, /dictated in English/);
  assert.match(prompt, /Haute/);
  assert.equal(fields['Priorité'], 'Haute');
  const { warning } = await interpret('buy milk', { choices: BASE_CHOICES, now: NOW });
  assert.equal(warning, 'Without a Gemini key, only the title and date are understood.');
}));

test('alarmes et agenda en anglais', inEnglish(() => {
  const context = { me: 'Alex', board: 'b', now: NOW, timeZone: 'America/Toronto' };
  assert.match(desiredAlarms([task()], context)[0].body, /^Due: Dec/);
  const [event] = desiredEvents([task()], context);
  assert.match(event.description, /^Managed by the app/);
  assert.ok(MARKER);
}));

test('démo en anglais : les tâches se lisent en anglais, les valeurs restent celles du modèle', inEnglish(async () => {
  const api = demoApi(NOW);
  const rows = (await api.get('demo', "'Tâches'!A2:U")).map(rowToTask);
  assert.ok(rows.some((r) => r['Tâche'] === 'Return the library books'));
  assert.ok(rows.every((r) => r['Statut'] === 'À faire'));
}));

test('tri par catégorie selon le nom affiché', inEnglish(() => {
  const list = ['Maison', 'Courses', 'Finances'].map((c) => task({ 'Catégorie': c }));
  assert.deepEqual(sort(list, 'category').map((x) => x['Catégorie']), ['Finances', 'Courses', 'Maison']);
}));

test('messages d\'erreur en anglais', inEnglish(() => {
  assert.throws(() => changeMembers(['Alex'], { to: 'alex' }), /already/);
}));

test('colonnes : chacune a un nom anglais', inEnglish(() => {
  assert.deepEqual(COLUMNS.filter((c) => fieldName(c) === c && !['ID', 'Description', 'Type', 'Participants'].includes(c)), []);
}));

test('recherche : trouve aussi par le nom affiché', inEnglish(async () => {
  const { search } = await import('../js/views.js');
  assert.equal(search([task({ 'Catégorie': 'Santé' })], 'health').length, 1);
  assert.equal(search([task({ 'Catégorie': 'Santé' })], 'santé').length, 1);
}));
