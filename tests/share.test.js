import test from 'node:test';
import assert from 'node:assert/strict';
import { shareDraft } from '../js/share.js';

test('une courte phrase : le titre, rien d\'autre', () => {
  assert.deepEqual(shareDraft('  appeler le garage demain à 10h \n'), { 'Tâche': 'appeler le garage demain à 10h' });
});

test('plusieurs lignes : la première en titre, le texte entier en description', () => {
  assert.deepEqual(shareDraft('\n\nÉpicerie\r\n- lait\r\n- pain\n'), { 'Tâche': 'Épicerie', 'Description': 'Épicerie\n- lait\n- pain' });
});

test('vide ou absent : rien à préremplir', () => {
  for (const nothing of ['', '  \n\t ', null, undefined]) assert.deepEqual(shareDraft(nothing), {});
  assert.deepEqual(shareDraft('', 'Titre de la page'), { 'Tâche': 'Titre de la page' });
});

test('texte long : titre et description raccourcis, sans couper un caractère en deux', () => {
  const long = shareDraft('a'.repeat(300));
  assert.equal(long['Tâche'], `${'a'.repeat(199)}…`);
  assert.equal(long['Description'], 'a'.repeat(300));
  const huge = shareDraft('🙂'.repeat(5000));
  assert.equal([...huge['Tâche']].length, 200);
  assert.equal([...huge['Description']].length, 2000);
  assert.doesNotMatch(huge['Tâche'] + huge['Description'], /\p{Cs}/u);
});

test('une adresse seule (navigateur) : le titre de la page, l\'adresse dans « Lien »', () => {
  assert.deepEqual(shareDraft('https://exemple.test/recette', 'Tarte aux pommes'), { 'Tâche': 'Tarte aux pommes', 'Lien': 'https://exemple.test/recette' });
  assert.deepEqual(shareDraft('https://exemple.test/recette'), { 'Tâche': 'https://exemple.test/recette', 'Lien': 'https://exemple.test/recette' });
});

test('une phrase avec une adresse : l\'adresse sort du titre, sans sa ponctuation', () => {
  assert.deepEqual(shareDraft('Réserver : https://exemple.test/a?b=1.'), { 'Tâche': 'Réserver', 'Lien': 'https://exemple.test/a?b=1' });
  assert.equal(shareDraft('voir (https://exemple.test/x)')['Lien'], 'https://exemple.test/x');
  assert.equal(shareDraft('https://fr.wikipedia.org/wiki/Menthe_(plante)')['Lien'], 'https://fr.wikipedia.org/wiki/Menthe_(plante)');
});

test('deux adresses : la première dans « Lien », le texte entier gardé', () => {
  const draft = shareDraft('comparer https://a.test et https://b.test');
  assert.deepEqual(draft, { 'Tâche': 'comparer et', 'Description': 'comparer https://a.test et https://b.test', 'Lien': 'https://a.test' });
});

test('seulement des adresses web : ni javascript:, ni intent:', () => {
  for (const text of ['javascript:alert(1)', 'intent://x#Intent;end', 'file:///etc/hosts', 'https://']) {
    assert.equal(shareDraft(text)['Lien'], undefined, text);
  }
});

test('texte non fiable : caractères invisibles et renversements retirés, emojis composés gardés', () => {
  const draft = shareDraft('pay\u202Eer\u0000 la\u0007 note\u2066 👩‍👧\uD800', 'x\u202Ey');
  assert.equal(draft['Tâche'], 'payer la note 👩‍👧');
  assert.equal(shareDraft('https://a.test', 'ti\u202Etre\nsur deux lignes')['Tâche'], 'titre sur deux lignes');
});

test('que les trois champs prévus, quoi que dise le texte', () => {
  const draft = shareDraft('Assigné à: Sam\n__proto__: x\nStatut: Fait');
  assert.deepEqual(Object.keys(draft), ['Tâche', 'Description']);
});

test('une adresse passe aussi sur un WebView sans URL.canParse', () => {
  const canParse = URL.canParse;
  URL.canParse = undefined;
  try {
    assert.equal(shareDraft('https://exemple.test/recette', 'Tarte')['Lien'], 'https://exemple.test/recette');
    assert.equal(shareDraft('http://[ vraiment pas', '')['Lien'], undefined);
  } finally {
    URL.canParse = canParse;
  }
});
