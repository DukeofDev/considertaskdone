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
  const { calls, api } = fake(200, {});
  await api.update('ID1', [{ range: "'Tâches'!F2", values: [['Fait']] }]);
  assert.equal(JSON.parse(calls[0].body).valueInputOption, 'RAW');
});

test('nouvelle ligne : insertion atomique, en texte (jamais en formule)', async () => {
  const { calls, api } = fake(200, { sheets: [{ properties: { sheetId: 42, title: 'Tâches' } }] });
  await api.insert('ID1', 'Tâches', 9, ['T-008', '=1+1', '']);
  const { requests } = JSON.parse(calls[1].body);
  assert.match(calls[1].url, /spreadsheets\/ID1:batchUpdate$/);
  assert.deepEqual(requests[0].insertDimension.range, { sheetId: 42, dimension: 'ROWS', startIndex: 8, endIndex: 9 });
  assert.equal(requests[1].updateCells.start.rowIndex, 8);
  assert.deepEqual(requests[1].updateCells.rows[0].values, [{ userEnteredValue: { stringValue: 'T-008' } }, { userEnteredValue: { stringValue: '=1+1' } }, {}]);
});

test('les erreurs gardent leur code pour le message à l\'écran', async () => {
  const { api } = fake(403, { error: { message: 'nope' } });
  await assert.rejects(api.get('ID1', 'x'), (e) => e.status === 403 && /nope/.test(e.message));
});

test('onglet manquant : ajouté par une requête addSheet', async () => {
  const { calls, api } = fake(200, {});
  await api.addTab('ID1', 'Schéma');
  assert.match(calls[0].url, /spreadsheets\/ID1:batchUpdate$/);
  assert.deepEqual(JSON.parse(calls[0].body).requests, [{ addSheet: { properties: { title: 'Schéma' } } }]);
});
