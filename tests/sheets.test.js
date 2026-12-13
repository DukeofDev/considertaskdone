import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetsApi } from '../js/sheets.js';

function fake(status, body) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: decodeURIComponent(url), ...init });
    return { ok: status < 400, status, json: async () => body };
  };
  return { calls, api: sheetsApi(() => 'jeton', fetch) };
}

test('lecture avec le jeton du visiteur', async () => {
  const { calls, api } = fake(200, { values: [['a']] });
  assert.deepEqual(await api.get('ID1', "'Tâches'!A1:W"), [['a']]);
  assert.match(calls[0].url, /spreadsheets\/ID1\/values\/'Tâches'!A1:W$/);
  assert.equal(calls[0].headers.Authorization, 'Bearer jeton');
});

test('écriture en texte brut (RAW) : les dates ne sont pas converties', async () => {
  const { calls, api } = fake(200, { updates: { updatedRange: "'Tâches'!A7:W7" } });
  assert.equal(await api.append('ID1', 'Tâches', ['T-001']), 7);
  assert.match(calls[0].url, /valueInputOption=RAW/);
  await api.update('ID1', [{ range: "'Tâches'!F2", values: [['Fait']] }]);
  assert.equal(JSON.parse(calls[1].body).valueInputOption, 'RAW');
});

test('les erreurs gardent leur code pour le message à l\'écran', async () => {
  const { api } = fake(403, { error: { message: 'nope' } });
  await assert.rejects(api.get('ID1', 'x'), (e) => e.status === 403 && /nope/.test(e.message));
});
