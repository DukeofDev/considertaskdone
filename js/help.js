// Aide intégrée et présentation en 3 écrans.
import { h } from './dom.js';
import { t } from './i18n.js';

export const SUPPORT = 'considertaskdone@gmail.com';
export const reportLink = () => h('a', { className: 'ghost button', href: `mailto:${SUPPORT}?subject=${encodeURIComponent(`ConsiderTaskDone : ${t('Signaler un problème')}`)}` }, t('Signaler un problème'));

const list = (...items) => h('ul', {}, items.map((text) => h('li', {}, text)));
const section = (title, ...items) => h('details', {}, h('summary', {}, title), list(...items));

export function helpPanel({ onClose }) {
  return h('div', { className: 'help' },
    h('h2', {}, t('Aide')),
    section(t('Premiers pas'),
      t('Touche + pour ajouter une tâche.'),
      t('Tes tâches : glisse vers la gauche quand c\'est fait, vers la droite pour remettre à demain.'),
      t('Tâche sans personne : glisse vers la gauche pour t\'en occuper, vers la droite pour la supprimer.'),
      t('Appui long sur une tâche : tous les détails.')),
    section(t('Dictée'),
      t('Touche 🎤 et dis la tâche, la date et l\'heure.'),
      t('Une heure dite sans préciser ? L\'appli demande : matin ou soir. Tu peux aussi le dire : « à 8 h du soir ».'),
      t('Rien n\'est ajouté avant que tu touches Ajouter.')),
    section(t('Partage'),
      t('⚙️ puis 👥 Membres : ajoute la personne avec son courriel Google.'),
      t('Elle ouvre le lien reçu, se connecte avec ce courriel, puis choisit la feuille une fois.')),
    section(t('Dépannage'),
      t('Connexion expirée : touche Reconnecter.'),
      t('Sans réseau, tes ajouts sont gardés et envoyés au retour.'),
      t('Micro bloqué : touche le champ « Tâche », puis le micro de ton clavier.'),
      t('Rappels : ⚙️ puis 📅 Rappels par l\'agenda (sur le site web).')),
    h('p', { className: 'hint' }, t('Support au meilleur effort par courriel, sans délai garanti.'), ' ', h('a', { href: `mailto:${SUPPORT}` }, SUPPORT)),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'primary', onclick: onClose }, t('Fermer'))));
}

export function tour() {
  const steps = [
    [t('Ajoute en parlant'), t('Dis la tâche et le moment. Si c\'est flou, l\'appli demande au lieu de deviner.')],
    [t('Partage avec les tiens'), t('Ajoute une personne avec son courriel : vous voyez la même liste.')],
    [t('Tes données restent à toi'), t('Tout est dans ta propre feuille Google.')],
  ];
  const box = h('section', { className: 'tour', 'aria-live': 'polite' });
  const show = (i) => box.replaceChildren(
    h('small', { className: 'hint' }, `${i + 1} / ${steps.length}`),
    h('h2', {}, steps[i][0]),
    h('p', {}, steps[i][1]),
    h('button', { type: 'button', className: 'ghost', onclick: () => show((i + 1) % steps.length) }, i < steps.length - 1 ? t('Suivant') : t('Revoir')));
  show(0);
  return box;
}
