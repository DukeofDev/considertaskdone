import test from 'node:test';
import assert from 'node:assert/strict';
import { connected, sessionKeeper } from '../js/session.js';
import { sheetsApi } from '../js/sheets.js';

const NOW = 1_000_000_000;
const alex = (over) => ({ email: 'alex@exemple.test', token: 'vieux', expires: NOW - 1, ...over });
function setup(session, renew) {
  const box = { session, calls: [] };
  box.keeper = sessionKeeper({
    get: () => box.session,
    set: (next) => { box.session = next; },
    renew: renew && (async (stale) => { box.calls.push(stale); return renew(stale); }),
    now: () => NOW,
  });
  return box;
}
const fresh = async () => ({ token: 'neuf', email: 'alex@exemple.test' });
const fail = (code) => async () => { throw Object.assign(new Error('non'), { code }); };

test('connecté : jeton valide, ou renouvelable tant que Google ne redemande pas l\'accord', () => {
  assert.equal(connected(null, true, NOW), false);
  assert.equal(connected(alex({ expires: NOW + 1 }), false, NOW), true);
  assert.equal(connected(alex(), false, NOW), false);
  assert.equal(connected(alex(), true, NOW), true);
  assert.equal(connected(alex({ lost: true }), true, NOW), false);
});

test('jeton valide : rendu tel quel, sans renouvellement', async () => {
  const box = setup(alex({ expires: NOW + 1000 }), fresh);
  assert.equal(await box.keeper.token(), 'vieux');
  assert.deepEqual(box.calls, []);
});

test('web : jeton expiré, pas de renouvellement, erreur 401', async () => {
  const box = setup(alex(), null);
  await assert.rejects(box.keeper.token(), { status: 401 });
});

test('appli : jeton expiré renouvelé en silence, une seule fois pour les demandes simultanées', async () => {
  const box = setup(alex(), fresh);
  assert.deepEqual(await Promise.all([box.keeper.token(), box.keeper.token()]), ['neuf', 'neuf']);
  assert.deepEqual(box.calls, ['vieux']);
  assert.equal(box.session.expires, NOW + 55 * 60000);
});

test('appli : le renouvellement vise le compte de la session, pas celui par défaut du téléphone', async () => {
  const asked = [];
  const box = { session: alex() };
  const keeper = sessionKeeper({ get: () => box.session, set: (next) => { box.session = next; }, renew: async (...args) => { asked.push(args); return fresh(); }, now: () => NOW });
  await keeper.token();
  assert.deepEqual(asked, [['vieux', 'alex@exemple.test']]);
});

test('sans réseau : on réessaiera, la personne reste connectée', async () => {
  const box = setup(alex(), fail('NETWORK'));
  await assert.rejects(box.keeper.token(), TypeError);
  assert.equal(connected(box.session, true, NOW), true);
});

test('Google redemande l\'accord : on propose de se reconnecter', async () => {
  const box = setup(alex(), fail('CONSENT'));
  await assert.rejects(box.keeper.token(), { status: 401 });
  assert.equal(connected(box.session, true, NOW), false);
  await assert.rejects(box.keeper.token(), { status: 401 });
  assert.equal(box.calls.length, 1);
});

test('jamais un autre compte à la place du sien', async () => {
  const box = setup(alex(), async () => ({ token: 'autre', email: 'sam@exemple.test' }));
  await assert.rejects(box.keeper.token(), { status: 401 });
  assert.equal(box.session.token, 'vieux');
  assert.equal(box.session.lost, true);
});

test('déconnexion pendant le renouvellement : la session ne revient pas', async () => {
  const box = setup(alex(), async () => { box.session = null; return fresh(); });
  await assert.rejects(box.keeper.token(), { status: 401 });
  assert.equal(box.session, null);
});

test('jeton refusé avant son heure : renouvelé et la demande repart', async () => {
  const box = setup(alex({ expires: NOW + 1000 }), fresh);
  const seen = [];
  const api = sheetsApi(box.keeper.token, box.keeper.fetch(async (url, options) => {
    seen.push(options.headers.Authorization);
    const ok = options.headers.Authorization === 'Bearer neuf';
    return { ok, status: ok ? 200 : 401, json: async () => ({ values: [['a']] }) };
  }));
  assert.deepEqual(await api.get('s', 'T!A1'), [['a']]);
  assert.deepEqual(seen, ['Bearer vieux', 'Bearer neuf']);
});

test('refusé même avec un jeton neuf : reconnexion, sans boucle', async () => {
  const box = setup(alex({ expires: NOW + 1000 }), fresh);
  let asked = 0;
  const send = box.keeper.fetch(async () => { asked++; return { status: 401 }; });
  assert.equal((await send('u', { headers: { Authorization: 'Bearer vieux' } })).status, 401);
  assert.equal(asked, 2);
  assert.equal(connected(box.session, true, NOW), false);
});

test('web : un refus rend la session expirée', async () => {
  const box = setup(alex({ expires: NOW + 1000 }), null);
  await box.keeper.fetch(async () => ({ status: 401 }))('u', { headers: { Authorization: 'Bearer vieux' } });
  assert.equal(connected(box.session, false, NOW), false);
});

test('deux demandes refusées avec le même vieux jeton : un seul renouvellement', async () => {
  const box = setup(alex({ expires: NOW + 1000 }), fresh);
  let release;
  const late = new Promise((resolve) => { release = resolve; });
  const send = box.keeper.fetch(async (url, options) => {
    const ok = options.headers.Authorization === 'Bearer neuf';
    if (url === 'lente' && !ok) await late; // son refus arrive après le renouvellement
    return { status: ok ? 200 : 401 };
  });
  const old = { headers: { Authorization: 'Bearer vieux' } };
  const slow = send('lente', old);
  assert.equal((await send('rapide', old)).status, 200);
  release();
  assert.equal((await slow).status, 200);
  assert.equal(box.calls.length, 1);
});
