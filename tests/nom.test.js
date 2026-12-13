import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test("l'interface et le manifeste portent le nom ConsiderTaskDone, pas l'ancien", () => {
  for (const file of ['index.html', 'js/app.js', 'manifest.webmanifest']) {
    const text = read(file);
    assert.ok(!text.includes('Tâches partagées'), `ancien nom dans ${file}`);
    assert.ok(text.includes('ConsiderTaskDone'), `nouveau nom absent de ${file}`);
  }
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.name, 'ConsiderTaskDone');
  assert.equal(manifest.short_name, 'ConsiderTaskDone');
});
