// Plusieurs tableaux connectés : couleurs, widget, agenda, alarmes et renommage.
import test from 'node:test';
import assert from 'node:assert/strict';
import EN from '../js/en.js';
import { COLORS, colored, freeColor, upsert, taskKey, splitKey } from '../js/boards.js';
import { widgetFor } from '../js/widget.js';
import { syncMirrors, syncMirror, MARKER } from '../js/mirror.js';
import { syncSheetAlarms } from '../js/alarms.js';
import { sheetsApi } from '../js/sheets.js';
import { home } from '../js/views.js';
import { rowToTask } from '../js/schema.js';

const task = (over = {}) => ({ ...rowToTask([]), 'ID': 'T-001', 'Tâche': 'Dentiste', 'Assigné à': 'Sam', 'Statut': 'À faire', 'Type': 'Tâche', 'Échéance': '2027-01-10 10:00', ...over });
const zone = 'America/Toronto';

test('les 11 couleurs de Google Agenda, chacune avec sa version anglaise', () => {
  assert.deepEqual(COLORS.map((c) => Number(c.id)).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(COLORS.map((c) => c.name).filter((n) => !(n in EN)), []);
});

test('liste d\'avant sans couleur : chacun en reçoit une différente, les choix faits restent', () => {
  const list = colored([{ id: 'a', title: 'A' }, { id: 'b', title: 'B', color: COLORS[0].id }, { id: 'c', title: 'C' }]);
  assert.equal(list[1].color, COLORS[0].id);
  assert.equal(new Set(list.map((b) => b.color)).size, 3);
  assert.deepEqual(list.map((b) => b.id), ['a', 'b', 'c']);
});

test('tableau connu : même place, même couleur ; nouveau : à la fin, couleur libre ; plus de 11 : on recommence', () => {
  let list = upsert([], { id: 'a', title: 'A' });
  list = upsert(list, { id: 'b', title: 'B' });
  const renamed = upsert(list, { id: 'a', title: 'Maison' });
  assert.deepEqual(renamed.map((b) => [b.id, b.title, b.color]), [['a', 'Maison', list[0].color], ['b', 'B', list[1].color]]);
  const full = COLORS.map((c, i) => ({ id: `s${i}`, color: c.id }));
  assert.ok(COLORS.some((c) => c.id === freeColor(full)));
});

test('clé d\'une tâche : feuille et numéro ; un numéro seul garde le tableau du geste', () => {
  assert.deepEqual(splitKey(taskKey('feuille_1-x', 'T-001'), 'autre'), { sheet: 'feuille_1-x', id: 'T-001' });
  assert.deepEqual(splitKey('T-001', 'autre'), { sheet: 'autre', id: 'T-001' });
});

test('accueil : mon nom peut changer d\'un tableau à l\'autre', () => {
  const tasks = [task({ 'Assigné à': 'Sam', sheet: 'a' }), task({ 'Assigné à': 'Samuel', sheet: 'b' }), task({ 'Assigné à': 'Sam', sheet: 'b' })];
  const view = home(tasks, (t) => (t.sheet === 'a' ? 'Sam' : 'Samuel'), new Date(2027, 0, 1));
  assert.deepEqual(view.tasks.map((t) => t.sheet), ['a', 'b']);
});

test('widget : les tâches de tous les tableaux, sans numéros en double, chacune avec son tableau', () => {
  const now = new Date(2027, 0, 10, 8, 0);
  const state = widgetFor([
    { id: 'a', title: 'Famille', me: 'Sam', tasks: [task({ 'Échéance': '2027-01-10 18:00' })] },
    { id: 'b', title: 'Travail', me: 'Samuel', readOnly: true, tasks: [task({ 'Assigné à': 'Samuel', 'Échéance': '2027-01-10 09:00' }), task({ 'ID': 'T-002', 'Assigné à': 'Zoé' })] },
  ], { now, board: 'a' });
  assert.deepEqual(state.items.map((i) => [i.id, i.who, i.mine, i.act]), [
    ['b|T-001', 'Travail', true, ''], ['b|T-002', 'Travail · Zoé', false, ''], ['a|T-001', 'Famille', true, 'postpone'],
  ]);
  assert.deepEqual([state.board, state.readOnly], ['a', false]);
});

test('widget avec un seul tableau : numéros et textes comme avant', () => {
  const state = widgetFor([{ id: 'a', title: 'Famille', me: 'Sam', tasks: [task()] }], { now: new Date(2027, 0, 10, 8, 0), board: 'a' });
  assert.deepEqual([state.items[0].id, state.items[0].who], ['T-001', '']);
});

// Agenda en mémoire.
function fakeAgenda() {
  const calendars = [], events = new Map(), calls = { inserted: 0, removed: 0, created: 0 };
  let n = 0;
  const stored = (body, id) => ({ ...structuredClone(body), id });
  return {
    calendars, events, calls,
    listCalendars: async () => calendars,
    createCalendar: async (body) => { calls.created++; const c = { ...body, id: 'cal' }; calendars.push(c); return c; },
    listEvents: async (cal, board) => [...events.values()].filter((e) => e.extendedProperties.private.board === board),
    insert: async (cal, body) => { calls.inserted++; const id = `e${++n}`; events.set(id, stored(body, id)); },
    update: async (cal, id, body) => { events.set(id, stored(body, id)); },
    remove: async (cal, id) => { calls.removed++; events.delete(id); },
  };
}
const seen = (api) => [...api.events.values()].map((e) => [e.extendedProperties.private.board, e.extendedProperties.private.taskId, e.colorId]).sort();
const two = (colorA = '7', colorB = '10', extra = {}) => ({
  timeZone: zone,
  sheets: [{ board: 'a', me: 'Sam', tasks: [task()], color: colorA, ...extra }, { board: 'b', me: 'Samuel', tasks: [task({ 'Assigné à': 'Samuel' })], color: colorB }],
});

test('agenda : un seul pour tous, une couleur par tableau, même numéro de tâche sans confusion', async () => {
  const api = fakeAgenda();
  const first = await syncMirrors(api, two());
  assert.deepEqual([first.total, first.created], [2, 2]);
  assert.ok(api.calendars[0].description.includes(MARKER));
  assert.deepEqual(seen(api), [['a', 'T-001', '7'], ['b', 'T-001', '10']]);
  const again = await syncMirrors(api, two());
  assert.deepEqual([again.created, again.updated, again.removed], [0, 0, 0]);
  assert.equal(api.calls.created, 1);
});

test('agenda : changer la couleur récrit les événements sans les recréer ; retirer un tableau n\'ôte que les siens', async () => {
  const api = fakeAgenda();
  await syncMirrors(api, two());
  const changed = await syncMirrors(api, two('11', '10', { colorAt: 1000 }));
  assert.deepEqual([changed.created, changed.updated, changed.removed], [0, 1, 0]);
  assert.equal(changed.colors, undefined);
  assert.deepEqual(seen(api), [['a', 'T-001', '11'], ['b', 'T-001', '10']]);
  await syncMirrors(api, { timeZone: zone, sheets: [{ board: 'a', tasks: [] }] });
  assert.deepEqual(seen(api), [['b', 'T-001', '10']]);
  assert.equal(api.calls.inserted, 2);
});

test('agenda : un autre appareil du compte ne fait pas changer la couleur à tour de rôle', async () => {
  const api = fakeAgenda();
  await syncMirrors(api, two('11', '10', { colorAt: 2000 })); // téléphone : couleur choisie
  // Ordinateur : couleurs données d'office, puis un choix plus ancien. Dans les deux cas l'agenda garde le plus récent.
  for (const extra of [{}, { colorAt: 1000 }]) {
    const other = await syncMirrors(api, two('3', '5', extra));
    assert.equal(other.updated, 0);
    assert.deepEqual(other.colors.a, { color: '11', colorAt: 2000 });
  }
  const newer = await syncMirrors(api, two('6', '10', { colorAt: 3000 }));
  assert.equal(newer.updated, 1);
  assert.deepEqual(seen(api), [['a', 'T-001', '6'], ['b', 'T-001', '10']]);
});

test('agenda : les événements d\'avant, sans couleur, la reçoivent sans doublon', async () => {
  const api = fakeAgenda();
  await syncMirror(api, { tasks: [task()], me: 'Sam', board: 'a', timeZone: zone });
  assert.equal([...api.events.values()][0].colorId, undefined);
  await syncMirror(api, { tasks: [task()], me: 'Sam', board: 'a', timeZone: zone, color: '7' });
  assert.deepEqual(seen(api), [['a', 'T-001', '7']]);
  assert.deepEqual([api.calls.inserted, api.calls.removed], [1, 0]);
});

function fakeAlarms() {
  const pending = new Map();
  return {
    pending,
    checkPermissions: async () => ({ display: 'granted' }),
    getPending: async () => ({ notifications: [...pending.values()] }),
    schedule: async ({ notifications }) => { for (const n of notifications) pending.set(n.id, n); },
    cancel: async ({ notifications }) => { for (const n of notifications) pending.delete(n.id); },
  };
}
const boardsOf = (plugin) => [...plugin.pending.values()].map((n) => n.extra.board).sort();

test('alarmes : chaque tableau sonne, et on ne retire que celles des tableaux donnés', async () => {
  const plugin = fakeAlarms();
  const now = new Date(2027, 0, 1);
  const ring = (over) => task({ 'Rappel ?': 'Oui', ...over });
  const a = { board: 'a', me: 'Sam', now, tasks: [ring()] }, b = { board: 'b', me: 'Sam', now, tasks: [ring()] };
  await syncSheetAlarms(plugin, [a, b]);
  assert.deepEqual(boardsOf(plugin), ['a', 'b']);
  await syncSheetAlarms(plugin, [{ ...a, tasks: [] }]); // b pas lu cette fois : ses alarmes restent
  assert.deepEqual(boardsOf(plugin), ['b']);
});

test('alarmes : un rappel en retard (alarme inexacte) reste, sauf si la tâche est faite', async () => {
  const plugin = fakeAlarms();
  const tasks = [task({ 'Rappel ?': 'Oui', 'Échéance': '2027-01-10 10:00' })];
  const sheet = (now, list = tasks) => [{ board: 'a', me: 'Sam', now, tasks: list }];
  await syncSheetAlarms(plugin, sheet(new Date(2027, 0, 1)));
  const count = plugin.pending.size;
  assert.ok(count > 0);
  await syncSheetAlarms(plugin, sheet(new Date(2027, 0, 10, 10, 5))); // l'heure est passée, Android n'a pas encore sonné
  assert.equal(plugin.pending.size, count);
  await syncSheetAlarms(plugin, sheet(new Date(2027, 0, 10, 10, 5), [{ ...tasks[0], 'Statut': 'Fait' }]));
  assert.equal(plugin.pending.size, 0);
});

test('alarmes : le plafond vaut pour l\'ensemble, les plus proches d\'abord', async () => {
  const plugin = fakeAlarms();
  const now = new Date(2027, 0, 1);
  const many = (month) => Array.from({ length: 150 }, (_, i) => task({ 'ID': `T-${i}`, 'Rappel ?': 'Oui', 'Échéance': `2027-0${month}-10 10:00` }));
  await syncSheetAlarms(plugin, [{ board: 'b', me: 'Sam', now, tasks: many(3) }, { board: 'a', me: 'Sam', now, tasks: many(2) }]);
  assert.equal(plugin.pending.size, 200);
  assert.equal(boardsOf(plugin).filter((x) => x === 'a').length, 150);
});

test('renommer : le nom de la feuille elle-même, et les refus gardent leur code', async () => {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, ...init }); return { ok: true, status: 200, json: async () => ({}) }; };
  await sheetsApi(() => 'jeton', fetch).rename('ID1', 'Maison');
  assert.match(calls[0].url, /spreadsheets\/ID1:batchUpdate$/);
  assert.deepEqual(JSON.parse(calls[0].body), { requests: [{ updateSpreadsheetProperties: { properties: { title: 'Maison' }, fields: 'title' } }] });
  const denied = sheetsApi(() => 'j', async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'non' } }) }));
  await assert.rejects(denied.rename('ID1', 'x'), (e) => e.status === 403);
});
