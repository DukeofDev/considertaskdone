import test from 'node:test';
import assert from 'node:assert/strict';
import { validEmail, inviteLink, inviteFrom, shareSheet } from '../js/invite.js';

const ID = '1AbC_def-GHIjklMNOpqrSTUvwxyz0123456789';

test('courriel', () => {
  assert.ok(validEmail(' sam@exemple.test '));
  for (const bad of ['', 'sam', 'sam@', '@exemple.test', 'a b@c.d', 'a@b.c, d@e.f']) assert.ok(!validEmail(bad), bad);
});

test('lien d\'invitation : aller et retour, et rien d\'autre qu\'un ID de feuille', () => {
  const link = inviteLink('https://app.considertaskdone.com/', ID);
  assert.equal(link, `https://app.considertaskdone.com/?invite=${ID}`);
  assert.equal(inviteFrom(new URL(link).search), ID);
  assert.equal(inviteFrom(''), null);
  assert.equal(inviteFrom('?invite=court'), null);
  assert.equal(inviteFrom(`?invite=${ID}%2F..%2Fx`), null);
});

test('partage : la personne reçoit le droit de modifier et le courriel contient le lien', async () => {
  let seen;
  const fetch = async (url, options) => { seen = { url: new URL(url), options }; return { ok: true, status: 200, json: async () => ({ id: 'p' }) }; };
  await shareSheet(fetch, 'jeton', ID, { email: ' sam@exemple.test ', message: 'viens' });
  assert.equal(seen.url.pathname, `/drive/v3/files/${ID}/permissions`);
  assert.equal(seen.url.searchParams.get('emailMessage'), 'viens');
  assert.equal(seen.url.searchParams.get('sendNotificationEmail'), 'true');
  assert.equal(seen.options.method, 'POST');
  assert.equal(seen.options.headers.Authorization, 'Bearer jeton');
  assert.deepEqual(JSON.parse(seen.options.body), { type: 'user', role: 'writer', emailAddress: 'sam@exemple.test' });
});

test('partage refusé : la raison de Google est montrée', async () => {
  const fetch = async () => ({ ok: false, status: 403, json: async () => ({ error: { message: 'no rights' } }) });
  await assert.rejects(shareSheet(fetch, 'j', ID, { email: 'sam@exemple.test' }), (e) => e.status === 403 && /no rights/.test(e.message));
});
