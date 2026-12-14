import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);

// Sans ce fichier, Android ouvre les liens d'invitation dans le navigateur au lieu de l'appli.
test('App Links : assetlinks.json désigne l\'appli Android et GitHub Pages le publie', () => {
  const links = JSON.parse(readFileSync(new URL('.well-known/assetlinks.json', root), 'utf8'));
  assert.equal(links.length, 1);
  assert.deepEqual(links[0].relation, ['delegate_permission/common.handle_all_urls']);
  assert.equal(links[0].target.namespace, 'android_app');
  assert.equal(links[0].target.package_name, 'com.considertaskdone.app');
  // Empreintes SHA-256 du certificat de signature : la forme exacte qu'Android attend.
  for (const print of links[0].target.sha256_cert_fingerprints) assert.match(print, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  assert.ok(existsSync(new URL('.nojekyll', root)), 'sans .nojekyll, Jekyll cache les dossiers en « . »');
});
