import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetTrialStart, trialNotices, syncNotices, createLicense } from '../js/license.js';
import { desiredAlarms } from '../js/alarms.js';
import { rowToTask } from '../js/schema.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-14T12:00:00Z');

// Les métadonnées d'une feuille, comme l'API Sheets les rend.
function fakeSheet(entries = [], { readOnly = false, down = false } = {}) {
  const sheet = { entries, writes: 0 };
  sheet.google = {
    token: async () => 'jeton',
    fetchFn: async (url, options) => {
      if (down) throw new TypeError('hors ligne');
      const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
      if (options.method === 'GET') return reply(sheet.entries.length ? { developerMetadata: sheet.entries } : {});
      if (readOnly) return reply({ error: { message: 'non' } }, 403);
      sheet.writes++;
      const [{ createDeveloperMetadata: made, updateDeveloperMetadata: changed }] = JSON.parse(options.body).requests;
      if (made) {
        assert.equal(made.developerMetadata.visibility, 'PROJECT');
        assert.deepEqual(made.developerMetadata.location, { spreadsheet: true });
        sheet.entries.push({ ...made.developerMetadata, metadataId: sheet.entries.length + 1 });
      } else {
        const id = changed.dataFilters[0].developerMetadataLookup.metadataId;
        sheet.entries.find((m) => m.metadataId === id).metadataValue = changed.developerMetadata.metadataValue;
      }
      return reply({});
    },
  };
  return sheet;
}

test('essai dans la feuille : une date par personne, créée à sa première ouverture', async () => {
  const sheet = fakeSheet();
  assert.equal(await sheetTrialStart(sheet.google, 'f', 'Alex@Exemple.test', NOW), null);
  assert.deepEqual(sheet.entries.map((m) => [m.metadataKey, m.metadataValue]), [['essai:alex@exemple.test', '2026-12-14T12:00:00.000Z']]);
  // Réinstallée dix jours plus tard : la feuille se souvient, rien n'est réécrit.
  assert.equal(await sheetTrialStart(sheet.google, 'f', 'alex@exemple.test', NOW + 10 * DAY), NOW);
  assert.equal(sheet.writes, 1);
  // Feuille de couple : sa date à elle est indépendante.
  assert.equal(await sheetTrialStart(sheet.google, 'f', 'marie@exemple.test', NOW + 10 * DAY), null);
  assert.equal(sheet.entries.length, 2);
});

test('essai dans la feuille : la plus ancienne date connue y est reportée', async () => {
  const sheet = fakeSheet([{ metadataId: 7, metadataKey: 'essai:alex@exemple.test', metadataValue: '2026-12-10T00:00:00.000Z' }]);
  const older = Date.parse('2026-11-01T00:00:00Z');
  assert.equal(await sheetTrialStart(sheet.google, 'f', 'alex@exemple.test', older), Date.parse('2026-12-10T00:00:00Z'));
  assert.equal(sheet.entries[0].metadataValue, '2026-11-01T00:00:00.000Z');
});

test('essai dans la feuille : lecture seule sans erreur, hors ligne à refaire', async () => {
  const sheet = fakeSheet([], { readOnly: true });
  assert.equal(await sheetTrialStart(sheet.google, 'f', 'a@b.c', NOW), null);
  await assert.rejects(sheetTrialStart(fakeSheet([], { down: true }).google, 'f', 'a@b.c', NOW), TypeError);
});

test('fin d\'essai : prévenu trois jours avant et le jour même, rien pour qui a acheté', () => {
  const end = NOW + 10 * DAY;
  const notices = trialNotices({ state: 'trial', end }, NOW);
  assert.deepEqual(notices.map((n) => Date.parse(n.schedule.at)), [end - 3 * DAY, end]);
  assert.ok(notices.every((n) => n.id > 0 && n.id < 2 ** 31 && n.extra.app === 'considertaskdone-essai'));
  // Le premier passé, le second garde son identifiant : rien à reprogrammer.
  assert.equal(trialNotices({ state: 'trial', end }, end - DAY)[0].id, notices[1].id);
  for (const state of ['owned', 'open', 'expired']) assert.deepEqual(trialNotices({ state, end }, NOW), [], state);
});

test('avis : seulement si les rappels sont déjà permis ; retirés après l\'achat ; les alarmes des tâches intactes', async () => {
  const pending = [{ id: 5, extra: { app: 'considertaskdone' } }];
  let display = 'denied';
  const plugin = {
    getPending: async () => ({ notifications: [...pending] }),
    checkPermissions: async () => ({ display }),
    schedule: async ({ notifications }) => { pending.push(...notifications); },
    cancel: async ({ notifications }) => { for (const { id } of notifications) pending.splice(pending.findIndex((n) => n.id === id), 1); },
  };
  await syncNotices(plugin, { state: 'trial', end: NOW + 10 * DAY }, NOW);
  assert.equal(pending.length, 1);
  display = 'granted';
  await syncNotices(plugin, { state: 'trial', end: NOW + 10 * DAY }, NOW);
  await syncNotices(plugin, { state: 'trial', end: NOW + 10 * DAY }, NOW);
  assert.equal(pending.length, 3);
  await syncNotices(plugin, { state: 'owned' }, NOW);
  assert.deepEqual(pending.map((n) => n.id), [5]);
});

test('alarmes des tâches : rien après la fin de l\'essai, tout une fois débloquée', () => {
  const task = (id, due) => ({ ...rowToTask([]), 'ID': id, 'Tâche': id, 'Assigné à': 'Alex', 'Statut': 'À faire', 'Échéance': due, 'Rappel ?': 'Oui' });
  const context = { me: 'Alex', board: 'b', now: new Date(2026, 11, 14) };
  const tasks = [task('T-1', '2026-12-20 10:00'), task('T-2', '2027-01-20 10:00')];
  const ids = (extra) => desiredAlarms(tasks, { ...context, ...extra }).map((n) => n.extra.taskId);
  assert.deepEqual(ids({}), ['T-1', 'T-2']);
  assert.deepEqual(ids({ until: new Date(2027, 0, 1).getTime() }), ['T-1']);
  assert.deepEqual(ids({ until: new Date(2026, 11, 1).getTime() }), []);
});

test('sans module (web, démo) : tout est ouvert, rien à l\'écran', async () => {
  const license = createLicense({ plugin: null });
  assert.equal(await license.check(), false);
  await license.sheets();
  assert.equal(license.settings(), null);
  assert.equal(license.banner(), null);
  assert.equal(license.until(), undefined);
});

test('module qui échoue : jamais bloquée à tort', async () => {
  const fail = async () => { throw new Error('panne'); };
  const license = createLicense({
    plugin: { status: fail, refresh: fail, addListener() {} }, notifications: () => null,
    user: () => 'a@b.c', boards: () => [], google: {}, site: '', ui: {},
  });
  assert.equal(await license.check(), false);
});

test('une date plus ancienne trouvée dans une feuille est transmise au téléphone', async () => {
  const sheet = fakeSheet([{ metadataId: 1, metadataKey: 'essai:a@b.c', metadataValue: new Date(NOW - 20 * DAY).toISOString() }]);
  const calls = [];
  const state = { enforced: true, state: 'trial', start: NOW, end: NOW + 30 * DAY, daysLeft: 30 };
  const license = createLicense({
    plugin: { status: async (data) => { calls.push(data); return state; }, refresh: async () => state, addListener() {} },
    notifications: () => null, user: () => 'a@b.c', boards: () => ['f'], google: sheet.google, site: '', ui: {},
  });
  await license.check();
  await license.sheets();
  await license.sheets(); // déjà vue : pas de seconde lecture
  assert.deepEqual(calls.filter((c) => c.sheetStart), [{ email: 'a@b.c', sheetStart: NOW - 20 * DAY }]);
  assert.equal(license.until(), state.end);
});

test('version hors de Google Play : aucune date écrite dans les feuilles', async () => {
  const sheet = fakeSheet();
  const state = { enforced: false, state: 'open', start: NOW, end: NOW + 30 * DAY };
  const license = createLicense({
    plugin: { status: async () => state, refresh: async () => state, addListener() {} },
    notifications: () => null, user: () => 'a@b.c', boards: () => ['f'], google: sheet.google, site: '', ui: {},
  });
  await license.check();
  await license.sheets();
  assert.equal(sheet.writes, 0);
  assert.equal(license.until(), undefined);
});

test('au démarrage, un achat déjà connu ne redit pas merci', async () => {
  let listener;
  const toasts = [];
  const license = createLicense({
    plugin: { status: async () => ({ state: 'trial', end: NOW }), refresh: async () => null, addListener: (name, fn) => { listener = fn; } },
    notifications: () => null, user: () => 'a@b.c', boards: () => [], google: {}, site: '',
    ui: { toast: (m) => toasts.push(m), reschedule() {} },
  });
  await listener({ state: 'owned' }); // Android répond avant le démarrage de la page
  assert.deepEqual(toasts, []);
  assert.equal(license.until(), undefined);
});
