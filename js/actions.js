// Règles métier : gestes, confirmation, valeurs par défaut.
import { rowToTask, UNASSIGNED } from './schema.js';
import { formatDate, formatDateTime, addDays } from './dates.js';

export const isOpen = (t) => t['Statut'] !== 'Fait' && t['Statut'] !== 'Annulé';

export const isFree = (t) => !t['Assigné à'] || t['Assigné à'] === UNASSIGNED;

// Cocher et décocher : la sienne, une libre, ou celle d'un membre sans compte Google (personne d'autre ne le ferait).
export const canToggle = (task, me, accounts = []) => isFree(task) || task['Assigné à'] === me || !accounts.includes(task['Assigné à']);

export function swipeActions(task, me) {
  if (!isOpen(task)) return { left: null, right: null };
  if (task['Assigné à'] === me) return { left: 'done', right: 'postpone' };
  if (isFree(task)) return { left: 'claim', right: 'cancel' };
  return { left: null, right: null };
}

export function changesFor(action, task, me, now = new Date()) {
  switch (action) {
    // Cocher une tâche libre la prend : on saura qui l'a faite.
    case 'done': return {
      'Statut': 'Fait', 'Terminé le': formatDateTime(now),
      // Libre : elle passe à mon nom, et on le note pour la libérer si je la décoche.
      ...(isFree(task) ? { 'Assigné à': me, takenBy: me } : task.takenBy && { takenBy: '' }),
    };
    case 'reopen': return {
      'Statut': 'À faire', 'Terminé le': '',
      // Réassignée entre-temps : le nouveau nom reste.
      ...(task.takenBy && { takenBy: '', ...(task.takenBy === task['Assigné à'] && { 'Assigné à': UNASSIGNED }) }),
    };
    case 'postpone': {
      const time = task['Échéance'].slice(11) || '09:00';
      return { 'Échéance': `${addDays(formatDate(now), 1)} ${time}` };
    }
    case 'claim': return { 'Assigné à': me };
    case 'cancel': return { 'Statut': 'Annulé' };
    default: throw new Error(`Action inconnue : ${action}`);
  }
}

export function validate(task, me, now = new Date()) {
  const t = { ...task };
  if (!t['Assigné à']) t['Assigné à'] = UNASSIGNED;
  if (t['Type'] === 'Rendez-vous' && t['Assigné à'] === UNASSIGNED) t['Assigné à'] = me;
  if (t['Récurrente ?'] !== 'Oui') { t['Fréquence'] = ''; t['Fin de récurrence'] = ''; }
  if (t['Rappel ?'] !== 'Oui') t['Fréquence du rappel'] = '';
  t['Terminé le'] = t['Statut'] === 'Fait' ? t['Terminé le'] || formatDateTime(now) : '';
  return t;
}

export const REMEMBERED = ['Assigné à', 'Priorité', 'Type', 'Catégorie'];

export function defaults(me, last = {}) {
  const t = { ...rowToTask([]), 'Assigné à': me, 'Priorité': 'Moyenne', 'Type': 'Tâche', 'Rappel ?': 'Oui', 'Récurrente ?': 'Non', 'Statut': 'À faire' };
  for (const key of REMEMBERED) if (last[key]) t[key] = last[key];
  return t;
}
