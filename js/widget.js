// Ce que le widget Android montre. L'appli prépare tout ; le widget ne fait que trier selon la date du jour.
import { isOpen } from './actions.js';
import { UNASSIGNED } from './schema.js';
import { involves } from './views.js';
import { formatDate, formatDateTime, addDays } from './dates.js';
import { t } from './i18n.js';

export function widgetState(tasks, { me, now = new Date() }) {
  const today = formatDate(now), last = addDays(today, 30);
  const items = tasks
    .map((task) => ({ task, date: task['Échéance'].slice(0, 10), mine: involves(task, me) || !task['Assigné à'] || task['Assigné à'] === UNASSIGNED }))
    // Un retard ne reste affiché que s'il me regarde ; les jours à venir apparaîtront le moment venu.
    .filter(({ task, date, mine }) => isOpen(task) && date && date <= last && (date >= today || mine))
    .sort((a, b) => a.task['Échéance'].localeCompare(b.task['Échéance']))
    .slice(0, 60)
    .map(({ task, date, mine }) => ({
      id: task['ID'], title: task['Tâche'], date, time: task['Échéance'].slice(11),
      who: [me, '', UNASSIGNED].includes(task['Assigné à']) ? '' : task['Assigné à'], mine,
    }));
  return {
    items,
    updated: formatDateTime(now).slice(11),
    labels: { today: t('Aujourd\'hui'), late: t('En retard'), empty: t('Rien de prévu.'), add: t('Ajouter une tâche'), dictate: t('Dicter'), updated: t('à jour à') },
  };
}
