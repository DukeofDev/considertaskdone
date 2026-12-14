// Petits guides animés, un par fonction, ouverts par le « ? » posé à côté.
import { h } from './dom.js';
import { t } from './i18n.js';

const el = (cls, ...children) => h('div', { className: cls }, ...children);

// Une carte qui glisse, avec ce que chaque côté déclenche.
const swipe = (name, left, right) => el('scene swipe',
  el('g-behind', h('span', {}, right), h('span', {}, left)),
  el('g-card', el('g-check'), h('span', {}, name)),
  el('g-finger'));

const GUIDES = {
  gestes: () => ({
    subject: t('gestes'), title: t('Glisser tes tâches'),
    scene: swipe(t('Appeler le garage'), t('✓ Fait'), t('Demain →')),
    lines: [t('Un toucher court sur une tâche : c\'est fait.'), t('Glisse vers la gauche : c\'est fait.'), t('Glisse vers la droite : remis à demain.'), t('Appui long sur une tâche : tous les détails.')],
  }),
  libres: () => ({
    subject: t('non assigné'), title: t('Tâches sans personne'),
    scene: swipe(t('Sortir le recyclage'), t('🙋 Je la prends'), t('Supprimer 🗑')),
    lines: [t('Glisse vers la gauche pour t\'en occuper.'), t('Glisse vers la droite pour la supprimer.')],
  }),
  dictee: () => ({
    subject: t('dictée'), title: t('Dicter une tâche'),
    scene: el('scene voice',
      el('g-mic', '🎤'),
      el('g-bubble', t('« Garage demain à 8 h »')),
      el('g-choices', el('g-pill', '8 h'), el('g-pill picked', '20 h')),
      el('g-finger')),
    lines: [t('Touche 🎤 et dis la tâche, la date et l\'heure.'), t('Heure pas claire ? L\'appli demande : matin ou soir.'), t('Rien n\'est ajouté avant que tu touches Ajouter.')],
  }),
  partage: () => ({
    subject: t('partage'), title: t('Partager avec les tiens'),
    scene: el('scene share',
      el('g-person', el('g-face', '🙂'), h('small', {}, t('Toi'))),
      el('g-mail', '✉️'),
      el('g-person other', el('g-face', '😀'), h('small', {}, t('Ton monde'))),
      el('g-list', '✓ ✓ ✓')),
    lines: [t('Ajoute la personne avec son courriel Google.'), t('Elle ouvre le lien reçu et se connecte avec ce courriel.'), t('Vous voyez la même liste.')],
  }),
  rappels: () => ({
    subject: t('rappels'), title: t('Être averti à l\'heure'),
    scene: el('scene bell',
      el('g-bell', '🔔'),
      el('g-note', h('strong', {}, t('Appeler le garage')), h('small', {}, '8:00'))),
    lines: [t('Tes tâches datées sont copiées dans ton Google Agenda.'), t('Ton téléphone sonne quand « Rappel ? » est à Oui.'), t('Change tes tâches ici, pas dans l\'agenda.')],
  }),
};

// Une seule fenêtre, par-dessus tout : un formulaire à moitié rempli reste intact dessous.
let box = null;
function openGuide(topic) {
  if (!box) {
    box = h('dialog', { id: 'guide', 'aria-labelledby': 'guide-title', onclick: (e) => { if (e.target === box) box.close(); } });
    document.body.append(box);
  }
  const { title, scene, lines } = GUIDES[topic]();
  scene.setAttribute('aria-hidden', 'true'); // le texte dit la même chose
  box.replaceChildren(el('stack',
    h('h2', { id: 'guide-title' }, title),
    scene,
    h('ul', {}, lines.map((line) => h('li', {}, line))),
    h('button', { type: 'button', className: 'primary', onclick: () => box.close() }, t('Compris'))));
  box.showModal();
}

export function helpDot(topic) {
  const name = t('Comment ça marche : {sujet}', { sujet: GUIDES[topic]().subject });
  return h('button', { type: 'button', className: 'dot', 'aria-label': name, title: name, onclick: () => openGuide(topic) }, h('span', { 'aria-hidden': 'true' }, '?'));
}
