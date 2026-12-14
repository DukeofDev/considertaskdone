// Composants partagés : titre de modale, état vide, carte de tableau.
import { h } from './dom.js';
import { icon } from './icons.js';

export const heading = (name, text, ...extra) => h('h2', { className: 'heading' }, icon(name), text, ...extra);
export const emptyState = (name, text) => h('div', { className: 'empty' }, icon(name), h('p', { className: 'hint' }, text));

// La couleur vient des données du tableau quand il y en a une ; sinon le repère reste neutre.
export const boardCard = (title, onclick) => h('button', { type: 'button', className: 'ghost boardcard', onclick },
  h('span', { className: 'board-color', 'aria-hidden': 'true' }), h('span', { className: 'name' }, title), icon('chevron-right'));
