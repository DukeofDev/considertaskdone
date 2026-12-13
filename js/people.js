// Fenêtre « Membres » : tableau des personnes à qui assigner des tâches (ajouter, renommer, supprimer).
import { h } from './dom.js';

export function peoplePanel({ names, me, readOnly, save, onClose }) {
  const error = h('p', { className: 'hint error', role: 'alert' });
  const run = async (button, change) => {
    button.disabled = true;
    error.textContent = '';
    try { await save(change); } catch (e) { error.textContent = e.message; button.disabled = false; }
  };

  function row(name) {
    const tr = h('tr', { 'data-name': name });
    const show = () => tr.replaceChildren(
      h('td', {}, name, name === me && h('span', { className: 'chip me' }, 'toi')),
      h('td', { className: 'tools' }, !readOnly && h('button', { type: 'button', className: 'icon', 'aria-label': `Renommer ${name}`, onclick: edit }, '✏️'),
        !readOnly && name !== me && h('button', { type: 'button', className: 'icon', 'aria-label': `Supprimer ${name}`, onclick: ask }, '🗑️')));
    const edit = () => {
      const input = h('input', { value: name, 'aria-label': `Nouveau nom de ${name}`, maxLength: 40 });
      tr.replaceChildren(h('td', { colSpan: 2 }, h('form', { className: 'inlineform', onsubmit: (e) => {
        e.preventDefault();
        if (input.value.trim() === name) return show();
        run(e.submitter, { from: name, to: input.value });
      } }, input, h('button', { type: 'submit', className: 'primary' }, 'OK'), h('button', { type: 'button', className: 'ghost', onclick: show }, 'Annuler'))));
      input.focus();
    };
    const ask = () => tr.replaceChildren(
      h('td', {}, `Supprimer ${name} ? Ses tâches restent.`),
      h('td', { className: 'tools' }, h('button', { type: 'button', className: 'ghost danger', onclick: (e) => run(e.currentTarget, { from: name }) }, 'Supprimer'),
        h('button', { type: 'button', className: 'ghost', onclick: show }, 'Non')));
    show();
    return tr;
  }

  const input = h('input', { id: 'newperson', placeholder: 'Nom à ajouter', 'aria-label': 'Nom à ajouter', maxLength: 40, autocomplete: 'off' });
  return h('div', { className: 'stack' },
    h('h2', {}, 'Membres'),
    h('p', { className: 'hint' }, 'Gardés dans la feuille : tous ceux qui la partagent voient la même liste.'),
    names.length ? h('table', { className: 'people' }, h('tbody', {}, names.map(row))) : h('p', { className: 'hint' }, 'Personne pour le moment.'),
    !readOnly && h('form', { className: 'inlineform', onsubmit: (e) => { e.preventDefault(); run(e.submitter, { to: input.value }); } },
      input, h('button', { type: 'submit', className: 'primary' }, 'Ajouter un membre')),
    error,
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'ghost', onclick: onClose }, 'Terminé')));
}
