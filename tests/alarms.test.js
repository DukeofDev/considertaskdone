import test from 'node:test';
import assert from 'node:assert/strict';
import { desiredAlarms, syncAlarms, cancelAlarms } from '../js/alarms.js';
import { rowToTask } from '../js/schema.js';

const now = new Date(2027, 0, 1, 12, 0);
const task = (over = {}) => ({ ...rowToTask([]), 'ID': 'T-001', 'Tâche': 'Dentiste', 'Assigné à': 'Sam', 'Statut': 'À faire', 'Échéance': '2027-01-10 10:00', 'Rappel ?': 'Oui', ...over });
const wanted = (tasks) => desiredAlarms(tasks, { me: 'Sam', board: 'B1', now });

// Le module de Capacitor, en mémoire.
function fakePlugin(display = 'granted') {
  const pending = new Map();
  const calls = { asked: 0, scheduled: 0, cancelled: 0 };
  return {
    pending, calls,
    checkPermissions: async () => ({ display }),
    requestPermissions: async () => { calls.asked++; display = display === 'prompt' ? 'granted' : display; return { display }; },
    getPending: async () => ({ notifications: [...pending.values()] }),
    schedule: async ({ notifications }) => { for (const n of notifications) { pending.set(n.id, n); calls.scheduled++; } },
    cancel: async ({ notifications }) => { for (const n of notifications) { pending.delete(n.id); calls.cancelled++; } },
  };
}
const sync = (plugin, tasks, board = 'B1') => syncAlarms(plugin, tasks, { me: 'Sam', board, now });

test('sonne pour mes tâches ouvertes, datées, avec Rappel à Oui, même pas encore envoyées', () => {
  const alarms = wanted([
    task(), task({ 'ID': 'T-002', 'Assigné à': 'Zoé' }), task({ 'ID': 'T-003', 'Statut': 'Fait' }),
    task({ 'ID': 'T-004', 'Échéance': '' }), task({ 'ID': 'T-005', 'Rappel ?': 'Non' }), task({ 'ID': 'nouveau-1', pending: true }),
  ]);
  assert.deepEqual(alarms.map((a) => a.extra.taskId).sort(), ['T-001', 'nouveau-1']);
});

test('à l\'heure prévue (9 h sans heure), ou selon la fréquence du rappel ; jamais dans le passé', () => {
  const at = (over) => wanted([task(over)]).map((a) => a.schedule.at);
  assert.deepEqual(at({}), [new Date(2027, 0, 10, 10, 0).toISOString()]);
  assert.deepEqual(at({ 'Échéance': '2027-01-10' }), [new Date(2027, 0, 10, 9, 0).toISOString()]);
  assert.deepEqual(at({ 'Fréquence du rappel': '1 jour avant, 1h avant' }),
    [new Date(2027, 0, 9, 10, 0).toISOString(), new Date(2027, 0, 10, 9, 0).toISOString()]);
  assert.deepEqual(at({ 'Échéance': '2027-01-01 11:00' }), []);
});

test('alarme : titre, canal « envolée », identifiant entier stable, réveille l\'appareil', () => {
  const [a] = wanted([task()]);
  assert.equal(a.title, 'Dentiste');
  assert.equal(a.channelId, 'envolee');
  assert.equal(a.schedule.allowWhileIdle, true);
  assert.ok(Number.isInteger(a.id) && a.id > 0 && a.id < 2 ** 31);
  assert.equal(wanted([task()])[0].id, a.id);
});

test('synchro : ne reprogramme rien d\'inchangé, remplace ce qui bouge, retire ce qui est fait', async () => {
  const plugin = fakePlugin();
  await sync(plugin, [task()]);
  await sync(plugin, [task()]);
  assert.deepEqual(plugin.calls, { asked: 0, scheduled: 1, cancelled: 0 });
  await sync(plugin, [task({ 'Échéance': '2027-01-11 10:00' })]);
  assert.deepEqual([...plugin.pending.values()].map((n) => n.schedule.at), [new Date(2027, 0, 11, 10, 0).toISOString()]);
  await sync(plugin, [task({ 'Statut': 'Fait' })]);
  assert.equal(plugin.pending.size, 0);
});

test('les alarmes d\'un autre tableau et des autres applis restent ; la déconnexion retire les nôtres', async () => {
  const plugin = fakePlugin();
  plugin.pending.set(7, { id: 7, title: 'autre chose' });
  await sync(plugin, [task()], 'B1');
  await sync(plugin, [task()], 'B2');
  assert.equal(plugin.pending.size, 3);
  await cancelAlarms(plugin);
  assert.deepEqual([...plugin.pending.keys()], [7]);
});

test('permission : demandée seulement quand il y a quelque chose à sonner ; refusée, on ne programme rien', async () => {
  const plugin = fakePlugin('prompt');
  await sync(plugin, []);
  assert.equal(plugin.calls.asked, 0);
  await sync(plugin, [task()]);
  assert.deepEqual(plugin.calls, { asked: 1, scheduled: 1, cancelled: 0 });
  const refused = fakePlugin('denied');
  await sync(refused, [task()]);
  assert.equal(refused.pending.size, 0);
});
