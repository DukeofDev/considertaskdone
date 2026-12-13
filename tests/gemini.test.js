import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize, interpret } from '../js/gemini.js';
import { BASE_CHOICES } from '../js/schema.js';

const NOW = new Date(2026, 11, 12, 15, 0);
const choices = { ...BASE_CHOICES, 'Assigné à': ['Non assigné', 'Sam', 'Zoé'] };
const reply = (obj) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });
const fail = (status) => ({ ok: false, status, json: async () => ({ error: { message: 'x' } }) });

test('seules les valeurs permises et bien formées sont gardées', () => {
  const out = sanitize({
    'Tâche': '  Dentiste ', 'Assigné à': 'zoe', 'Priorité': 'Urgentissime', 'Échéance': '2026-02-31 10:00',
    'Fréquence du rappel': '1 jour avant, bientôt', 'Lien': 'javascript:alert(1)', 'ID': 'T-001', 'Statut': 'Fait',
    'Durée estimée (min)': 45,
  }, choices);
  assert.deepEqual(out, { 'Tâche': 'Dentiste', 'Assigné à': 'Zoé', 'Fréquence du rappel': '1 jour avant', 'Rappel ?': 'Oui', 'Durée estimée (min)': '45' });
});

test('sans clé : repli local avec titre et échéance', async () => {
  const r = await interpret('appeler le garage demain à 10h', { key: '', choices, now: NOW });
  assert.equal(r.source, 'local');
  assert.deepEqual(r.fields, { 'Tâche': 'appeler le garage', 'Échéance': '2026-12-13 10:00' });
});

test('avec clé : Gemini complète, la clé va dans l\'en-tête seulement', async () => {
  let seen;
  const fetch = async (url, init) => { seen = { url, init }; return reply({ 'Tâche': 'Appeler le garage', 'Assigné à': 'Sam', 'Fréquence': 'Mensuelle' }); };
  const r = await interpret('Sam appelle le garage demain à 10h chaque mois', { key: 'CLE', choices, now: NOW, fetch });
  assert.equal(r.source, 'gemini');
  assert.equal(r.fields['Assigné à'], 'Sam');
  assert.equal(r.fields['Récurrente ?'], 'Oui');
  assert.equal(r.fields['Échéance'], '2026-12-13 10:00');
  assert.equal(seen.init.headers['x-goog-api-key'], 'CLE');
  assert.ok(!seen.url.includes('CLE'));
  assert.match(seen.init.body, /2026-12-12/);
  assert.match(seen.init.body, /Zoé/);
});

test('modèle indisponible : on essaie le suivant', async () => {
  const urls = [];
  const fetch = async (url) => { urls.push(url); return urls.length === 1 ? fail(404) : reply({ 'Tâche': 'ok' }); };
  const r = await interpret('ok', { key: 'CLE', choices, now: NOW, fetch, models: ['a', 'b'] });
  assert.equal(r.source, 'gemini');
  assert.equal(urls.length, 2);
});

test('clé refusée ou réseau coupé : repli local avec un avertissement clair', async () => {
  const bad = await interpret('lait demain', { key: 'CLE', choices, now: NOW, fetch: async () => fail(400) });
  assert.equal(bad.source, 'local');
  assert.match(bad.warning, /clé/i);
  const off = await interpret('lait demain', { key: 'CLE', choices, now: NOW, fetch: async () => { throw new Error('offline'); } });
  assert.equal(off.fields['Tâche'], 'lait');
  assert.ok(off.warning);
});

const PHRASE = 'RDV dentiste pour Zoé demain 10h, priorité haute, rappelle-moi la veille';
async function sent(members = ['Non assigné', 'Sam', 'Zoé']) {
  let body;
  const fetch = async (url, init) => { body = JSON.parse(init.body); return reply({ 'Tâche': 'ok' }); };
  await interpret(PHRASE, { key: 'CLE', choices: { ...BASE_CHOICES, 'Assigné à': members }, now: NOW, fetch });
  return { prompt: body.contents[0].parts[0].text, schema: body.generationConfig.responseSchema };
}

test('le contexte envoyé : date, fuseau, membres, règles et exemples', async () => {
  const { prompt } = await sent();
  assert.match(prompt, /samedi, 2026-12-12 15:00/);
  assert.ok(prompt.includes(Intl.DateTimeFormat().resolvedOptions().timeZone));
  assert.match(prompt, /Membres : Sam, Zoé/);
  assert.match(prompt, /« RDV ».*Rendez-vous/);
  assert.match(prompt, /la veille.*1 jour avant/);
  assert.match(prompt, /Santé/);
  assert.match(prompt, /Exemple/);
  assert.match(prompt, /2026-12-13 10:00/);
});

test('aucun nom codé en dur : sans membres, aucun nom dans le contexte', async () => {
  const { prompt } = await sent(['Non assigné']);
  const context = prompt.slice(0, prompt.lastIndexOf('Phrase :'));
  assert.doesNotMatch(context, /Eric|Marie-Ève|Lucas|Isaac|Gaaël|Sam|Zoé/);
  assert.match(context, /Membres : aucun/);
});

test('les listes fermées sont imposées à Gemini, et les autres champs peuvent être nuls', async () => {
  const { schema } = await sent();
  assert.deepEqual(schema.properties['Assigné à'].enum, ['Non assigné', 'Sam', 'Zoé']);
  assert.deepEqual(schema.properties['Priorité'].enum, ['Basse', 'Moyenne', 'Haute']);
  assert.deepEqual(schema.properties['Type'].enum, ['Tâche', 'Rendez-vous']);
  assert.equal(schema.properties['Lieu'].nullable, true);
});

test('réponse complète : les 7 champs du test d\'acceptation arrivent au formulaire', async () => {
  const fetch = async () => reply({
    'Tâche': 'Rendez-vous dentiste pour Zoé', 'Échéance': '2026-12-13 10:00', 'Priorité': 'Haute', 'Type': 'Rendez-vous',
    'Catégorie': 'Santé', 'Fréquence du rappel': '1 jour avant', 'Participants': 'zoe', 'Lieu': null,
  });
  const { fields } = await interpret(PHRASE, { key: 'CLE', choices, now: NOW, fetch });
  assert.deepEqual(fields, {
    'Tâche': 'Rendez-vous dentiste pour Zoé', 'Échéance': '2026-12-13 10:00', 'Priorité': 'Haute', 'Type': 'Rendez-vous',
    'Catégorie': 'Santé', 'Rappel ?': 'Oui', 'Fréquence du rappel': '1 jour avant', 'Participants': 'Zoé',
  });
});

test('chaque champ est exigé (nul au besoin) : Gemini ne peut pas en sauter', async () => {
  const { schema } = await sent();
  const fields = Object.keys(schema.properties);
  assert.deepEqual(schema.required, fields);
  assert.deepEqual(schema.propertyOrdering, fields);
  for (const f of fields) assert.equal(schema.properties[f].nullable, f !== 'Tâche', f);
});

test('un « null » écrit en texte ne remplit pas le champ', () => {
  assert.deepEqual(sanitize({ 'Tâche': 'ok', 'Lieu': 'null', 'Description': 'NULL', 'Participants': 'null' }, choices), { 'Tâche': 'ok' });
});
