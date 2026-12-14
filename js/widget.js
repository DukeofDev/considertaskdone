// Ce que le widget Android montre. L'appli prépare tout ; le widget ne fait que trier selon la date du jour.
import { isOpen } from './actions.js';
import { UNASSIGNED } from './schema.js';
import { involves } from './views.js';
import { formatDate, formatDateTime, addDays } from './dates.js';
import { t } from './i18n.js';

export function widgetState(tasks, { me, now = new Date(), board = '', readOnly = false, ticked = [] }) {
  const today = formatDate(now), last = addDays(today, 30);
  const all = tasks
    .map((task) => {
      const free = !task['Assigné à'] || task['Assigné à'] === UNASSIGNED;
      return { task, date: task['Échéance'].slice(0, 10), free, mine: involves(task, me) || free };
    })
    .sort((a, b) => a.task['Échéance'].localeCompare(b.task['Échéance']));
  const item = ({ task, date, mine }, act) => ({
    id: task['ID'], title: task['Tâche'], date, time: task['Échéance'].slice(11),
    who: [me, '', UNASSIGNED].includes(task['Assigné à']) ? '' : task['Assigné à'], mine, act,
  });
  // Cochées aujourd'hui : gardées sous les autres, un deuxième toucher les remet à faire.
  // `ticked` : cochées depuis ce widget, gardées même si elles sont à quelqu'un d'autre.
  const done = all
    .filter(({ task, date, mine }) => (mine || ticked.includes(task['ID'])) && date && task['Statut'] === 'Fait' && task['Terminé le'].startsWith(today))
    .slice(0, 20)
    .map((entry) => ({ ...item(entry, ''), done: today }));
  const open = all
    // Un retard ne reste affiché que s'il me regarde ; les jours à venir apparaîtront le moment venu.
    .filter(({ task, date, mine }) => isOpen(task) && date && date <= last && (date >= today || mine))
    .slice(0, 60 - done.length)
    .map((entry) => item(entry, entry.task['Assigné à'] === me ? 'postpone' : entry.free ? 'claim' : ''));
  return {
    board,
    readOnly,
    items: [...open, ...done],
    updated: formatDateTime(now).slice(11),
    day: today,
    labels: {
      today: t('Aujourd\'hui'), late: t('En retard'), empty: t('Rien de prévu.'), add: t('Ajouter une tâche'), dictate: t('Dicter'), updated: t('à jour à'),
      undo: t('Fait · touche pour annuler'), postpone: t('Reporter à demain'), claim: t('Je m\'en occupe'), postponed: t('Reportée à demain'), refresh: t('Actualiser'),
    },
  };
}
