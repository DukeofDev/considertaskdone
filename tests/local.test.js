import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocal, memoryDb } from '../js/local.js';
import { createStore } from '../js/store.js';
import { memoryApi } from '../js/memory.js';
import { templateSheets, rowToTask } from '../js/schema.js';

// Une feuille en mémoire qu'on peut couper du réseau, comme fetch le ferait.
function setup() {
  const sheets = templateSheets('Alex');
  const api = memoryApi({ s1: { 'Tâches': sheets.tasks, 'Schéma': sheets.schema } });
  const net = { up: true, loseInsertReply: false, loseUpdateReply: false };
  const guard = (name) => async (...args) => {
    if (!net.up) throw new TypeError('Failed to fetch');
    if (name === 'get' && net.slow) { net.slow(); net.slow = null; }
    const out = await api[name](...args);
    if (name === 'insert' && net.loseInsertReply) { net.loseInsertReply = false; net.up = false; throw new TypeError('Failed to fetch'); }
    if (name === 'update' && net.loseUpdateReply && args[1].some((d) => d.range.includes('!F'))) { net.loseUpdateReply = false; net.up = false; throw new TypeError('Failed to fetch'); }
    return out;
  };
  const wrapped = Object.fromEntries(['get', 'update', 'insert', 'addTab'].map((n) => [n, guard(n)]));
  let clock = new Date(2026, 11, 13, 10, 0);
  const now = () => clock;
  const at = (h, m) => { clock = new Date(2026, 11, 13, h, m); };
  const notices = [];
  const device = (email = 'alex@exemple.test', db = memoryDb()) => createLocal({
    remote: createStore(wrapped, 's1', { email, now }), db, key: `${email}.s1`, email, now,
    onNotice: (m) => notices.push(m),
  });
  const rows = () => api.data.s1['Tâches'].slice(1).filter((r) => r[1]);
  return { net, device, rows, at, notices };
}
const draft = (title, over = {}) => ({ ...rowToTask([]), 'Tâche': title, 'Assigné à': 'Alex', 'Statut': 'À faire', 'Créé par': 'Alex', ...over });
const titles = (view) => view.tasks.map((t) => t['Tâche']);

test('hors ligne : les tâches déjà vues restent lisibles après réouverture', async () => {
  const { net, device } = setup();
  const db = memoryDb();
  const a = device(undefined, db);
  await a.create(draft('un'));
  await a.load();
  net.up = false;
  const reopened = device(undefined, db);
  assert.deepEqual(titles(await reopened.cached()), ['un']);
  await assert.rejects(reopened.load(), TypeError);
});

test('hors ligne : un ajout est gardé, puis envoyé une seule fois au retour du réseau', async () => {
  const { net, device, rows, at } = setup();
  const a = device();
  await a.load();
  net.up = false;
  const made = await a.create(draft('hors ligne'));
  assert.ok(made.queued);
  assert.deepEqual(titles(await a.cached()), ['hors ligne']);
  assert.equal(await a.pending(), 1);
  net.up = true;
  at(11, 30);
  await a.sync();
  await a.sync();
  assert.equal(rows().length, 1);
  assert.equal(rows()[0][0], 'T-001');
  assert.equal(rows()[0][8], '2026-12-13 10:00'); // date de création : quand la personne l'a tapée
  assert.equal(await a.pending(), 0);
});

test('modifier une tâche pas encore envoyée suit la tâche jusqu\'à son vrai ID', async () => {
  const { net, device, rows } = setup();
  const a = device();
  await a.load();
  net.up = false;
  const made = await a.create(draft('x'));
  await a.update(made['ID'], { 'Statut': 'Fait' });
  net.up = true;
  await a.sync();
  assert.equal(rows()[0][5], 'Fait');
  await a.update(made['ID'], { 'Statut': 'À faire' }); // l'écran avait encore l'ancien ID
  assert.equal(rows()[0][5], 'À faire');
});

test('réponse perdue après un ajout : pas de doublon à la reprise', async () => {
  const { net, device, rows } = setup();
  const a = device();
  await a.load();
  net.loseInsertReply = true;
  await a.create(draft('une seule'));
  net.up = true;
  await a.sync();
  assert.equal(rows().length, 1);
  assert.equal(await a.pending(), 0);
});

test('dernière modification gagne : un vieux changement hors ligne n\'écrase pas un plus récent', async () => {
  const { net, device, rows, at, notices } = setup();
  const alex = device();
  const sam = device('sam@exemple.test');
  await alex.create(draft('partagée'));
  await alex.load();
  await sam.load();
  net.up = false;
  at(10, 5);
  await alex.update('T-001', { 'Échéance': '2026-12-20 09:00' });
  net.up = true;
  at(10, 20);
  await sam.update('T-001', { 'Échéance': '2026-12-25 09:00' });
  await alex.sync();
  assert.equal(rows()[0][4], '2026-12-25 09:00');
  assert.equal(await alex.pending(), 0);
  assert.match(notices[0], /partagée.*sam@exemple\.test/);
});

test('dernière modification gagne : le changement hors ligne plus récent passe', async () => {
  const { net, device, rows, at, notices } = setup();
  const alex = device();
  const sam = device('sam@exemple.test');
  await alex.create(draft('partagée'));
  await sam.load();
  at(10, 5);
  await sam.update('T-001', { 'Échéance': '2026-12-25 09:00' });
  net.up = false;
  at(10, 20);
  await alex.load().catch(() => {});
  await alex.update('T-001', { 'Échéance': '2026-12-20 09:00' });
  net.up = true;
  at(12, 0);
  await alex.sync();
  assert.equal(rows()[0][4], '2026-12-20 09:00');
  assert.match(rows()[0][22], /alex.*10:20/); // signé à l'heure du geste
  assert.equal(notices.length, 0);
});

test('geste appliqué après coup (widget) : n\'écrase pas un changement plus récent, même envoyé tout de suite', async () => {
  const { device, rows, at, notices } = setup();
  const alex = device();
  const sam = device('sam@exemple.test');
  await alex.create(draft('partagée'));
  await alex.load();
  await sam.load();
  at(10, 20);
  await sam.update('T-001', { 'Échéance': '2026-12-25 09:00' });
  at(10, 5); // l'heure du toucher, plus ancienne que la retouche de Sam
  await alex.update('T-001', { 'Échéance': '2026-12-20 09:00' }, { late: true });
  assert.equal(rows()[0][4], '2026-12-25 09:00');
  assert.match(notices[0], /partagée.*sam@exemple\.test/);
});

test('récurrente cochée : la suivante est créée même si la réponse s\'est perdue', async () => {
  const { net, device, rows } = setup();
  const a = device();
  await a.create(draft('arroser', { 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire', 'Échéance': '2026-12-14 09:00' }));
  await a.load();
  net.loseUpdateReply = true;
  await a.update('T-001', { 'Statut': 'Fait' });
  net.up = true;
  await a.sync();
  assert.deepEqual(rows().map((r) => [r[4], r[5]]), [['2026-12-14 09:00', 'Fait'], ['2026-12-21 09:00', 'À faire']]);
});

test('un changement refusé pour de bon est retiré de la file, sans bloquer les suivants', async () => {
  const { net, device, rows, notices } = setup();
  const a = device();
  await a.load();
  net.up = false;
  await a.update('T-404', { 'Statut': 'Fait' });
  await a.create(draft('après'));
  net.up = true;
  await a.sync();
  assert.equal(rows().length, 1);
  assert.equal(await a.pending(), 0);
  assert.match(notices[0], /introuvable/);
});

test('en ligne, un refus remonte à l\'écran qui l\'a demandé', async () => {
  const { device } = setup();
  const a = device();
  await a.load();
  await assert.rejects(a.update('T-404', { 'Statut': 'Fait' }), /introuvable/);
  assert.equal(await a.pending(), 0);
});

test('membres : impossible tant que des changements attendent', async () => {
  const { net, device } = setup();
  const a = device();
  await a.load();
  net.up = false;
  await a.create(draft('en attente'));
  await assert.rejects(a.saveMember({ to: 'Zoé' }), /attendent/);
});

test('en ligne, une horloge en retard n\'empêche pas la modification qu\'on fait maintenant', async () => {
  const { device, rows, at, notices } = setup();
  const alex = device();
  const sam = device('sam@exemple.test');
  await alex.create(draft('partagée'));
  await alex.load();
  await sam.load();
  at(10, 20);
  await sam.update('T-001', { 'Échéance': '2026-12-25 09:00' });
  at(10, 5); // le téléphone d'Alex retarde de 15 minutes
  await alex.update('T-001', { 'Échéance': '2026-12-20 09:00' });
  assert.equal(rows()[0][4], '2026-12-20 09:00');
  assert.equal(notices.length, 0);
});

test('réponse perdue et minute qui change pendant l\'envoi : on ne se prend pas soi-même pour un conflit', async () => {
  const { net, device, rows, at, notices } = setup();
  const a = device();
  await a.create(draft('arroser', { 'Récurrente ?': 'Oui', 'Fréquence': 'Hebdomadaire', 'Échéance': '2026-12-14 09:00' }));
  await a.load();
  net.slow = () => at(10, 1); // Google répond après le changement de minute
  net.loseUpdateReply = true;
  await a.update('T-001', { 'Statut': 'Fait' });
  net.up = true;
  await a.sync();
  assert.equal(rows().length, 2);
  assert.equal(notices.length, 0);
});

test('comptes : la copie de l\'appareil les garde hors ligne', async () => {
  const { device, net } = setup();
  const phone = device();
  await phone.load();
  await phone.markAccount('Alex');
  net.up = false;
  assert.deepEqual((await phone.cached()).choices['Comptes'], ['Alex']); // sans relecture : sinon l'écran la perdrait
});
