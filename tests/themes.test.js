import test from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, NEUTRAL, contrast } from '../js/themes.js';

test('6 thèmes, Graphite menthe en premier', () => {
  assert.equal(THEMES.length, 6);
  assert.equal(THEMES[0].name, 'Graphite menthe');
});

test('contraste ≥ 4,5:1 pour chaque thème, clair et sombre', () => {
  assert.ok(Math.abs(contrast('#000000', '#ffffff') - 21) < 0.01);
  for (const theme of THEMES) for (const mode of ['light', 'dark']) {
    const { accent, onAccent } = theme[mode], n = NEUTRAL[mode];
    const where = `${theme.name} ${mode}`;
    assert.ok(contrast(accent, onAccent) >= 4.5, `texte sur accent : ${where}`);
    assert.ok(contrast(accent, n.card) >= 4.5, `accent sur carte : ${where}`);
    assert.ok(contrast(accent, n.bg) >= 4.5, `accent sur fond : ${where}`);
    assert.ok(contrast(accent, theme[mode].accentSoft) >= 4.5, `accent sur sélection : ${where}`);
    assert.ok(contrast(n.subtle, n.card) >= 4.5, `texte atténué : ${where}`);
    for (const k of ['text', 'muted', 'danger']) assert.ok(contrast(n[k], n.card) >= 4.5 && contrast(n[k], n.bg) >= 4.5, `${k} ${mode}`);
  }
});
