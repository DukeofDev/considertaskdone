// Fenêtre « Membres » : tableau des personnes à qui assigner des tâches (ajouter, renommer, supprimer).
import { h } from './dom.js';
import { t } from './i18n.js';
import { helpDot } from './guide.js';
import { changeMembers } from './members.js';
import { validEmail } from './invite.js';

// `share(courriel)` partage la feuille ; absent dans la démo.
export function peoplePanel({ names, me, readOnly, save, share, notice, onClose }) {
  const error = h('p', { className: 'hint error', role: 'alert' });
  const attempt = async (button, job) => {
    button.disabled = true;
    error.textContent = '';
    try { await job(); } catch (e) { error.textContent = e.message; button.disabled = false; }
  };
  const run = (button, change) => attempt(button, () => save(change));
  const address = (value) => {
    if (!validEmail(value)) throw new Error(t('Ce courriel n\'est pas valide.'));
    return value.trim();
  };

  function row(name) {
    const tr = h('tr', { 'data-name': name });
    const show = () => tr.replaceChildren(
      h('td', {}, name, name === me && h('span', { className: 'chip me' }, t('toi'))),
      h('td', { className: 'tools' }, !readOnly && share && name !== me && h('button', { type: 'button', className: 'icon', 'aria-label': t('Partager la feuille avec {name}', { name }), onclick: invite }, '✉️'),
        !readOnly && h('button', { type: 'button', className: 'icon', 'aria-label': t('Renommer {name}', { name }), onclick: edit }, '✏️'),
        !readOnly && name !== me && h('button', { type: 'button', className: 'icon', 'aria-label': t('Supprimer {name}', { name }), onclick: ask }, '🗑️')));
    const edit = () => {
      const input = h('input', { value: name, 'aria-label': t('Nouveau nom de {name}', { name }), maxLength: 40 });
      tr.replaceChildren(h('td', { colSpan: 2 }, h('form', { className: 'inlineform', onsubmit: (e) => {
        e.preventDefault();
        if (input.value.trim() === name) return show();
        run(e.submitter, { from: name, to: input.value });
      } }, input, h('button', { type: 'submit', className: 'primary' }, 'OK'), h('button', { type: 'button', className: 'ghost', onclick: show }, t('Annuler')))));
      input.focus();
    };
    const invite = () => {
      const input = h('input', { type: 'email', 'aria-label': t('Courriel de {name}', { name }), placeholder: t('Courriel Google (Gmail)') });
      tr.replaceChildren(h('td', { colSpan: 2 }, h('form', { className: 'inlineform', noValidate: true, onsubmit: (e) => {
        e.preventDefault();
        attempt(e.submitter, async () => share(address(input.value)));
      } }, input, h('button', { type: 'submit', className: 'primary' }, t('Partager')), h('button', { type: 'button', className: 'ghost', onclick: show }, t('Annuler')))));
      input.focus();
    };
    const ask = () => tr.replaceChildren(
      h('td', {}, t('Supprimer {name} ? Ses tâches restent.', { name }), share && h('p', { className: 'hint' }, t('L\'accès à la feuille, lui, se retire dans Google Sheets.'))),
      h('td', { className: 'tools' }, h('button', { type: 'button', className: 'ghost danger', onclick: (e) => run(e.currentTarget, { from: name }) }, t('Supprimer')),
        h('button', { type: 'button', className: 'ghost', onclick: show }, t('Non'))));
    show();
    return tr;
  }

  const input = h('input', { id: 'newperson', placeholder: t('Nom à ajouter'), 'aria-label': t('Nom à ajouter'), maxLength: 40, autocomplete: 'off' });
  const email = share && h('input', { id: 'newemail', type: 'email', placeholder: t('Son courriel (facultatif)'), 'aria-label': t('Son courriel (facultatif)'), autocomplete: 'off' });
  // Le partage d'abord : s'il est refusé, rien n'est ajouté et on peut recommencer.
  const add = async () => {
    changeMembers(names, { to: input.value });
    if (email?.value.trim()) await share(address(email.value));
    await save({ to: input.value });
  };
  return h('div', { className: 'stack' },
    h('h2', {}, t('Membres'), helpDot('partage')),
    h('p', { className: 'hint' }, t('Gardés dans la feuille : tous ceux qui la partagent voient la même liste.')),
    names.length ? h('table', { className: 'people' }, h('tbody', {}, names.map(row))) : h('p', { className: 'hint' }, t('Personne pour le moment.')),
    notice && h('p', { className: 'banner', role: 'status' }, notice),
    !readOnly && h('form', { className: 'inlineform', noValidate: true, onsubmit: (e) => { e.preventDefault(); attempt(e.submitter, add); } },
      input, email, h('button', { type: 'submit', className: 'primary' }, t('Ajouter un membre'))),
    !readOnly && share && h('p', { className: 'hint' }, t('Avec un courriel, la feuille est partagée tout de suite et Google envoie l\'invitation.')),
    error,
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'ghost', onclick: onClose }, t('Terminé'))));
}
