import test from 'node:test';
import assert from 'node:assert/strict';
import { desiredEvents, reconcile, syncMirror, calendarApi, MARKER } from '../js/mirror.js';
import { rowToTask } from '../js/schema.js';

const zone = 'America/Toronto';
const task = (over = {}) => ({ ...rowToTask([]), 'ID': 'T-001', 'Tâche': 'Dentiste', 'Assigné à': 'Sam', 'Statut': 'À faire', 'Échéance': '2027-01-10 10:00', ...over });
const wanted = (tasks, me = 'Sam') => desiredEvents(tasks, { me, board: 'B1', timeZone: zone });

// Agenda en mémoire qui répond comme Google (dates avec décalage, rappels sans « overrides » si vides).
function fakeApi() {
  const calendars = [], events = new Map();
  let n = 0;
  const stored = (body, id) => {
    const at = (p) => ({ dateTime: new Date(p.dateTime).toISOString(), timeZone: p.timeZone });
    const reminders = body.reminders.overrides.length ? body.reminders : { useDefault: false };
    return { ...structuredClone(body), id, start: at(body.start), end: at(body.end), reminders };
  };
  return {
    calendars, events,
    listCalendars: async () => calendars,
    createCalendar: async (body) => { const c = { ...body, id: `cal${calendars.length + 1}` }; calendars.push(c); return c; },
    listEvents: async (cal, board) => [...events.values()].filter((e) => e.extendedProperties.private.board === board),
    insert: async (cal, body) => { const id = `e${++n}`; events.set(id, stored(body, id)); },
    update: async (cal, id, body) => { events.set(id, stored(body, id)); },
    remove: async (cal, id) => { events.delete(id); },
  };
}
const sync = (api, tasks) => syncMirror(api, { tasks, me: 'Sam', board: 'B1', timeZone: zone });

test('seules mes tâches ouvertes et datées vont à l\'agenda', () => {
  const list = [
    task(), task({ 'ID': 'T-002', 'Assigné à': 'Zoé', 'Participants': 'Sam' }), task({ 'ID': 'T-003', 'Statut': 'Fait' }),
    task({ 'ID': 'T-004', 'Statut': 'Annulé' }), task({ 'ID': 'T-005', 'Échéance': '' }), task({ 'ID': 'nouveau-1', pending: true }),
  ];
  assert.deepEqual(wanted(list).map((e) => e.extendedProperties.private.taskId), ['T-001']);
});

test('événement : titre, ID privé, durée (30 min par défaut), rappels, avertissement', () => {
  const [e] = wanted([task({ 'Rappel ?': 'Oui', 'Fréquence du rappel': '1 jour avant, 1h avant', 'Lieu': 'Clinique' })]);
  assert.equal(e.summary, 'Dentiste');
  assert.deepEqual(e.start, { dateTime: '2027-01-10T10:00:00', timeZone: zone });
  assert.deepEqual(e.end, { dateTime: '2027-01-10T10:30:00', timeZone: zone });
  assert.deepEqual(e.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }, { method: 'popup', minutes: 1440 }] });
  assert.equal(e.location, 'Clinique');
  assert.match(e.description, /les changements faits ici seront remplacés/);
  assert.equal(wanted([task({ 'Durée estimée (min)': '120', 'Échéance': '2027-01-10 23:00' })])[0].end.dateTime, '2027-01-11T01:00:00');
  assert.deepEqual(wanted([task({ 'Rappel ?': 'Non', 'Fréquence du rappel': '1h avant' })])[0].reminders.overrides, []);
  assert.deepEqual(wanted([task({ 'Rappel ?': 'Oui' })])[0].reminders.overrides, [{ method: 'popup', minutes: 0 }]);
  assert.equal(wanted([task({ 'Échéance': '2027-01-10' })])[0].start.dateTime, '2027-01-10T09:00:00');
});

test('premier passage : agenda dédié créé, puis plus rien à faire au second', async () => {
  const api = fakeApi();
  const first = await sync(api, [task({ 'Rappel ?': 'Oui', 'Fréquence du rappel': '1h avant' }), task({ 'ID': 'T-002' })]);
  assert.deepEqual([first.created, first.updated, first.removed], [2, 0, 0]);
  assert.equal(api.calendars[0].summary, 'ConsiderTaskDone');
  assert.ok(api.calendars[0].description.includes(MARKER));
  const second = await sync(api, [task({ 'Rappel ?': 'Oui', 'Fréquence du rappel': '1h avant' }), task({ 'ID': 'T-002' })]);
  assert.deepEqual([second.created, second.updated, second.removed], [0, 0, 0]);
  assert.equal(api.calendars.length, 1);
});

test('la feuille gagne : déplacé = réécrit, supprimé = recréé, doublon = retiré, fait = retiré', async () => {
  const api = fakeApi();
  await sync(api, [task(), task({ 'ID': 'T-002' })]);
  const [first, second] = [...api.events.values()];
  first.start.dateTime = '2027-02-01T15:00:00.000Z';
  api.events.delete(second.id);
  assert.deepEqual(await sync(api, [task(), task({ 'ID': 'T-002' })]), { calendarId: 'cal1', total: 2, silent: 2, created: 1, updated: 1, removed: 0 });
  api.events.set('copie', { ...structuredClone([...api.events.values()][0]), id: 'copie' });
  assert.equal((await sync(api, [task(), task({ 'ID': 'T-002' })])).removed, 1);
  assert.equal((await sync(api, [task({ 'Statut': 'Fait' }), task({ 'ID': 'T-002' })])).removed, 1);
  assert.equal(api.events.size, 1);
});

test('on ne touche jamais aux événements d\'un autre tableau', async () => {
  const api = fakeApi();
  await syncMirror(api, { tasks: [task()], me: 'Sam', board: 'AUTRE', timeZone: zone });
  await sync(api, []);
  assert.equal(api.events.size, 1);
});

test('client Google : jeton dans l\'en-tête, pages suivies, filtre sur le tableau', async () => {
  const seen = [];
  const fetch = async (url, init = {}) => {
    seen.push({ url, init });
    const next = url.includes('pageToken') ? {} : { nextPageToken: 'p2' };
    return { ok: true, status: 200, json: async () => ({ items: [{ id: String(seen.length) }], ...next }) };
  };
  const events = await calendarApi(() => 'JETON', fetch).listEvents('cal@x', 'B1');
  assert.equal(events.length, 2);
  assert.match(seen[0].url, /calendars\/cal%40x\/events\?.*privateExtendedProperty=board%3DB1/);
  assert.equal(seen[0].init.headers.Authorization, 'Bearer JETON');
  const bad = calendarApi(() => 'J', async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'non' } }) }));
  await assert.rejects(bad.listCalendars(), (e) => e.status === 403);
});

test('le bilan dit combien de tâches sont copiées et combien ne sonneront pas', async () => {
  const result = await sync(fakeApi(), [task(), task({ 'ID': 'T-002', 'Rappel ?': 'Oui' })]);
  assert.equal(result.total, 2);
  assert.equal(result.silent, 1);
});

test('l\'ancien agenda « Tâches » (ancien projet Google, plus modifiable) est laissé de côté', async () => {
  const api = fakeApi();
  api.calendars.push({ id: 'vieux', summary: 'Tâches', description: 'Miroir [taches-partagees-miroir]' });
  await sync(api, [task()]);
  assert.deepEqual(api.calendars.map((c) => c.summary), ['Tâches', 'ConsiderTaskDone']);
});
