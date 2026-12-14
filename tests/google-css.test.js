import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// La fenêtre de Google (choisir un tableau) est posée dans notre page avec ces classes : une règle à nous
// du même nom la déforme. « .picker » la rabougrissait à 10,5 rem, boutons coupés.
test('aucun style à nous ne touche la fenêtre Google Picker', () => {
  const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(css.match(/\.(picker|picker-dialog[\w-]*|modal-dialog[\w-]*)(?![\w-])/g), null);
});
