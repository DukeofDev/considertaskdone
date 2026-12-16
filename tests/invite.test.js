import test from 'node:test';
import assert from 'node:assert/strict';
import { validEmail, inviteLink, inviteFrom, inviteDetails, inviteFromUrl, inAppBrowser, intentLink, sendInvite, shareSheet } from '../js/invite.js';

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

const SITE = 'https://app.considertaskdone.com/';

test('lien : qui invite et le nom du tableau vont après le « # », jamais envoyés au site', () => {
  const url = new URL(inviteLink(SITE, ID, { from: 'Marie-Ève', board: 'Maison & chalet' }));
  assert.equal(url.search, `?invite=${ID}`);
  assert.deepEqual(inviteDetails(url.hash), { from: 'Marie-Ève', board: 'Maison & chalet' });
  // Rien à dire : pas de « # » (le titre par défaut n'apprend rien à personne).
  assert.equal(inviteLink(SITE, ID, { from: '', board: 'ConsiderTaskDone' }), `${SITE}?invite=${ID}`);
});

test('lien : détails absents, trop longs ou piégés', () => {
  assert.deepEqual(inviteDetails(''), { from: '', board: '' });
  const long = inviteDetails(`#de=${'a'.repeat(500)}&tableau=${encodeURIComponent('🎉'.repeat(80))}`);
  assert.equal(long.from, 'a'.repeat(40));
  assert.equal(long.board, '🎉'.repeat(40)); // un emoji n'est pas coupé en deux
  // Retours à la ligne et caractères qui inversent le sens du texte : retirés.
  assert.equal(inviteDetails(`#de=${encodeURIComponent('  Alex\n‮gnp.exe\u0000 ')}`).from, 'Alex gnp.exe');
  assert.equal(new URL(inviteLink(SITE, ID, { from: 'x'.repeat(99) })).hash, `#de=${'x'.repeat(40)}`);
});

test('lien reçu par l\'appli Android : seulement notre adresse', () => {
  assert.deepEqual(inviteFromUrl(inviteLink(SITE, ID, { from: 'Alex' }), SITE), { id: ID, from: 'Alex', board: '' });
  for (const bad of [`http://app.considertaskdone.com/?invite=${ID}`, `https://ailleurs.example/?invite=${ID}`, SITE, `${SITE}?invite=court`, 'pas une adresse', '']) {
    assert.equal(inviteFromUrl(bad, SITE), null, bad);
  }
});

test('navigateur intégré à une autre appli : reconnu, les vrais navigateurs non', () => {
  const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 8';
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
  const inside = [
    `${android}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 [FB_IAB/Orca-Android;FBAV/490.0]`,
    `${android}; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36`,
    `${iphone} Mobile/15E148 [FBAN/MessengerForiOS;FBAV/490.0]`,
    `${iphone} Mobile/15E148 Instagram 360.0`,
    `${iphone} Mobile/15E148`,
  ];
  const real = [
    `${android}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36`,
    `${android}) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0 Mobile Safari/537.36`,
    `${iphone} Version/18.0 Mobile/15E148 Safari/604.1`,
    `${iphone} CriOS/130.0 Mobile/15E148 Safari/604.1`,
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
    'Mozilla/5.0 (X11; Linux x86_64) Online/1.0 Chrome/130.0 Safari/537.36',
  ];
  for (const ua of inside) assert.equal(inAppBrowser(ua), true, ua);
  for (const ua of real) assert.equal(inAppBrowser(ua), false, ua);
  assert.equal(inAppBrowser(`${iphone} Mobile/15E148`, true), false); // ajouté à l'écran d'accueil
});

test('ouvrir dans une appli précise : le « # » du lien est conservé', () => {
  const link = inviteLink(SITE, ID, { from: 'Alex' });
  assert.equal(intentLink(link, 'com.considertaskdone.app'),
    `intent://app.considertaskdone.com/?invite=${ID}#de=Alex#Intent;scheme=https;package=com.considertaskdone.app;S.browser_fallback_url=${encodeURIComponent(link)};end`);
});

test('envoyer : feuille de partage du téléphone, sinon copie, sinon à la main', async () => {
  const data = { title: 'T', text: 'viens', url: `${SITE}?invite=${ID}` };
  const seen = [];
  const clipboard = { writeText: async (x) => seen.push(['copie', x]) };
  const plugin = { share: async (x) => seen.push(['natif', x]) };
  assert.equal(await sendInvite({ plugin, navigator: { clipboard } }, data), 'shared');
  assert.equal(await sendInvite({ navigator: { share: async (x) => seen.push(['web', x]), clipboard } }, data), 'shared');
  assert.equal(await sendInvite({ navigator: { clipboard } }, data), 'copied');
  assert.deepEqual(seen, [['natif', { title: 'T', text: `viens\n${data.url}` }], ['web', data], ['copie', data.url]]);

  const refuse = (name) => async () => { throw Object.assign(new Error('non'), { name }); };
  assert.equal(await sendInvite({ navigator: { share: refuse('AbortError'), clipboard } }, data), 'cancelled');
  assert.equal(await sendInvite({ navigator: { share: refuse('NotAllowedError'), clipboard } }, data), 'copied');
  assert.equal(await sendInvite({ navigator: { clipboard: { writeText: refuse('NotAllowedError') } } }, data), 'manual');
  assert.equal(await sendInvite({ navigator: {} }, data), 'manual');
});

test('lien d\'invitation : porte le nom de la personne invitée, après le « # » seulement', () => {
  const link = inviteLink(SITE, ID, { from: 'Alex', name: 'Marie-Ève' });
  const url = new URL(link);
  assert.equal(url.search, `?invite=${ID}`);
  assert.equal(inviteDetails(url.hash).name, 'Marie-Ève');
  assert.equal(inviteFromUrl(link, SITE).name, 'Marie-Ève');
  assert.equal('name' in inviteDetails('#de=Alex'), false);
});
