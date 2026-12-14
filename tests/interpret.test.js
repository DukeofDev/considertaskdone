import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize, interpret } from '../js/interpret.js';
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

test('titre et échéance lus dans la phrase', async () => {
  const r = await interpret('appeler le garage demain à 10h', { choices, now: NOW });
  assert.equal(r.source, 'local');
  assert.deepEqual(r.fields, { 'Tâche': 'appeler le garage', 'Échéance': '2026-12-13 10:00' });
});

test('tout se passe sur l\'appareil : aucun appel réseau, même avec une ancienne clé', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => { calls.push(url); throw new Error('réseau interdit'); });
  const r = await interpret('RDV dentiste pour Zoé demain 10h, priorité haute, rappelle-moi la veille', { key: 'ANCIENNE', choices, now: NOW });
  assert.deepEqual(calls, []);
  assert.equal(r.source, 'local');
  assert.deepEqual(r.fields, {
    'Tâche': 'RDV dentiste pour Zoé', 'Échéance': '2026-12-13 10:00', 'Type': 'Rendez-vous', 'Priorité': 'Haute',
    'Catégorie': 'Santé', 'Rappel ?': 'Oui', 'Fréquence du rappel': '1 jour avant', 'Participants': 'Zoé',
  });
});

test('un « null » écrit en texte ne remplit pas le champ', () => {
  assert.deepEqual(sanitize({ 'Tâche': 'ok', 'Lieu': 'null', 'Description': 'NULL', 'Participants': 'null' }, choices), { 'Tâche': 'ok' });
});
