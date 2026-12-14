import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (name) => readFileSync(new URL(name, root));
const size = (png) => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`; // en-tête IHDR

test('chaque icône du manifeste existe, à la taille annoncée, et reste disponible hors ligne', () => {
  const { icons } = JSON.parse(read('manifest.webmanifest'));
  for (const icon of icons) assert.equal(size(read(icon.src)), icon.sizes, icon.src);
  const wanted = icons.map((i) => `${i.sizes} ${i.purpose ?? 'any'}`);
  for (const w of ['192x192 any', '512x512 any', '512x512 maskable']) assert.ok(wanted.includes(w), w);
  const sw = read('sw.js').toString();
  const links = [...read('index.html').toString().matchAll(/rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(links.length, 2, 'onglet et écran d\'accueil iPhone');
  for (const src of [...links, ...icons.map((i) => i.src)]) {
    assert.ok(existsSync(new URL(src, root)), src);
    assert.ok(sw.includes(`'./${src}'`), `sw.js garde ${src}`);
  }
});

test('l\'appli Android emballe les icônes', () => {
  assert.match(read('mobile/www.mjs').toString(), /'icons'/);
});
