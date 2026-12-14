import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);

test('hors ligne : tous les fichiers de la page sont gardés par le service worker', () => {
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const listed = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]);
  const needed = ['', 'index.html', 'css/style.css', 'icons/icon-192.png', 'manifest.webmanifest',
    ...readdirSync(new URL('js/', root)).map((f) => `js/${f}`)];
  assert.deepEqual(needed.filter((f) => !listed.includes(f)), []);
  assert.deepEqual(listed.filter((f) => f && !existsSync(new URL(f, root))), []);
});
