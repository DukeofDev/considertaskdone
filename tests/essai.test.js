import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const files = (dir) => readdirSync(new URL(dir, root), { recursive: true }).map(String).sort();

test('les anciennes adresses d\'essai ne font plus que renvoyer vers l\'appli', () => {
  for (const dir of ['trial/', 'essai/']) {
    assert.deepEqual(files(dir), ['index.html', 'sw.js', 'unregister.js'], dir);
    assert.match(readFileSync(new URL(`${dir}index.html`, root), 'utf8'), /content="0; url=\.\.\/"/, dir);
    assert.match(readFileSync(new URL(`${dir}sw.js`, root), 'utf8'), /unregister\(\)/, dir);
  }
});

test('plus rien de publié n\'appelle Gemini', () => {
  for (const dir of ['js/', 'trial/', 'essai/']) {
    for (const f of files(dir)) assert.doesNotMatch(readFileSync(new URL(dir + f, root), 'utf8'), /generativelanguage|aistudio/, dir + f);
  }
});
