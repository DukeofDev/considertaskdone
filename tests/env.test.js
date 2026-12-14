import test from 'node:test';
import assert from 'node:assert/strict';
import { envOf, siteFor, allowedTitle, tagTitle } from '../js/env.js';

test('environnement : sous-domaines dev et test, sinon production', () => {
  assert.equal(envOf('dev.considertaskdone.com'), 'dev');
  assert.equal(envOf('test.considertaskdone.com'), 'test');
  assert.equal(envOf('app.considertaskdone.com'), '');
  assert.equal(envOf('dev.ailleurs.example'), '');
  assert.equal(envOf('localhost'), '');
  assert.equal(envOf('localhost', 'test'), 'test'); // appli Android
});

test('environnement : adresse des liens d\'invitation', () => {
  assert.equal(siteFor('', 'https://app.considertaskdone.com/'), 'https://app.considertaskdone.com/');
  assert.equal(siteFor('dev', 'https://app.considertaskdone.com/'), 'https://dev.considertaskdone.com/');
});

test('environnement : hors production, la vraie feuille est refusée', () => {
  assert.equal(allowedTitle('Famille', 'dev'), false);
  assert.equal(allowedTitle('Famille [test]', 'dev'), false);
  assert.equal(allowedTitle('Famille [dev]', 'dev'), true);
  assert.equal(allowedTitle('Famille', ''), true);
  assert.equal(tagTitle('ConsiderTaskDone 2', 'test'), 'ConsiderTaskDone 2 [test]');
  assert.equal(tagTitle('Famille [dev]', 'dev'), 'Famille [dev]');
  assert.equal(tagTitle('Famille', ''), 'Famille');
});
