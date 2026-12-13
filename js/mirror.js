// Miroir Google Agenda : sens unique feuille → agenda. La feuille gagne toujours.
// Chaque personne reflète SES tâches ouvertes et datées dans son agenda « ConsiderTaskDone ».
import { isOpen } from './actions.js';
import { t } from './i18n.js';

export const MARKER = '[considertaskdone-miroir]';
const calendar = () => ({ summary: 'ConsiderTaskDone', description: t('Miroir de ConsiderTaskDone. Ne pas renommer ce repère : {marker}', { marker: MARKER }) });
const notice = () => t('Géré par l\'appli — pour modifier, ouvre la tâche dans l\'appli ; les changements faits ici seront remplacés.');
const UNITS = { sem: 10080, jou: 1440, h: 60, min: 1 };

const pad = (n) => String(n).padStart(2, '0');
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;

// « 1 jour avant » → 1440. Une valeur maison illisible est ignorée.
function minutesBefore(label) {
  const m = /(\d+)\s*(sem|jou|h|min)/i.exec(label);
  return m ? Math.min(Number(m[1]) * UNITS[m[2].toLowerCase()], 40320) : null;
}

export function reminders(task) {
  if (task['Rappel ?'] !== 'Oui') return [];
  const minutes = task['Fréquence du rappel'].split(',').map(minutesBefore).filter((n) => n !== null);
  return [...new Set(minutes.length ? minutes : [0])].sort((a, b) => a - b).slice(0, 5)
    .map((n) => ({ method: 'popup', minutes: n }));
}

// Sans heure, la tâche est prévue à 9 h.
export function dueDate(task) {
  const due = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?/.exec(task['Échéance']);
  return due && new Date(+due[1], due[2] - 1, +due[3], +(due[4] ?? 9), +(due[5] ?? 0));
}

export function desiredEvents(tasks, { me, board, timeZone }) {
  return tasks.flatMap((task) => {
    const start = dueDate(task);
    if (task.pending || !start || !isOpen(task) || task['Assigné à'] !== me) return [];
    const end = new Date(start.getTime() + (Number(task['Durée estimée (min)']) || 30) * 60000);
    return [{
      summary: task['Tâche'],
      description: [task['Description'], notice()].filter(Boolean).join('\n\n'),
      location: task['Lieu'],
      start: { dateTime: local(start), timeZone },
      end: { dateTime: local(end), timeZone },
      reminders: { useDefault: false, overrides: reminders(task) },
      transparency: 'transparent',
      extendedProperties: { private: { board, taskId: task['ID'] } },
    }];
  });
}

const minutesOf = (e) => (e.reminders?.overrides ?? []).map((r) => r.minutes).sort((a, b) => a - b).join();

function matches(found, want) {
  return ['summary', 'description', 'location'].every((k) => (found[k] ?? '') === want[k])
    && ['start', 'end'].every((k) => Date.parse(found[k]?.dateTime) === Date.parse(want[k].dateTime))
    && found.reminders?.useDefault === false && minutesOf(found) === minutesOf(want);
}

export async function reconcile(api, calendarId, board, desired) {
  const byTask = new Map();
  const extra = [];
  for (const event of await api.listEvents(calendarId, board)) {
    const id = event.extendedProperties?.private?.taskId;
    if (byTask.has(id)) extra.push(event);
    else byTask.set(id, event);
  }
  const count = { created: 0, updated: 0, removed: 0 };
  for (const want of desired) {
    const id = want.extendedProperties.private.taskId;
    const found = byTask.get(id);
    byTask.delete(id);
    if (!found) {
      await api.insert(calendarId, want);
      count.created++;
    } else if (!matches(found, want)) {
      await api.update(calendarId, found.id, want);
      count.updated++;
    }
  }
  for (const event of [...byTask.values(), ...extra]) {
    await api.remove(calendarId, event.id);
    count.removed++;
  }
  return count;
}

// L'agenda se retrouve par son repère : un autre appareil du même compte réutilise le même.
export async function syncMirror(api, { tasks, me, board, timeZone }) {
  const found = (await api.listCalendars()).find((c) => c.description?.includes(MARKER));
  const calendarId = found?.id ?? (await api.createCalendar({ ...calendar(), timeZone })).id;
  const desired = desiredEvents(tasks, { me, board, timeZone });
  const silent = desired.filter((e) => !e.reminders.overrides.length).length;
  return { calendarId, total: desired.length, silent, ...await reconcile(api, calendarId, board, desired) };
}

export function calendarApi(token, fetchFn = (...a) => fetch(...a)) {
  const BASE = 'https://www.googleapis.com/calendar/v3';
  async function call(path, method = 'GET', body) {
    const response = await fetchFn(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${await token()}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (response.status === 204) return {};
    const json = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw Object.assign(new Error(json.error?.message ?? t('Erreur Google {status}', { status: response.status })), { status: response.status });
    }
    return json;
  }
  async function all(path, query) {
    const items = [];
    let pageToken = '';
    do {
      const params = new URLSearchParams({ ...query, ...(pageToken && { pageToken }) });
      const page = await call(`${path}?${params}`);
      items.push(...page.items ?? []);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return items;
  }
  const events = (cal) => `/calendars/${encodeURIComponent(cal)}/events`;
  return {
    listCalendars: () => all('/users/me/calendarList', { maxResults: '250' }),
    createCalendar: (body) => call('/calendars', 'POST', body),
    listEvents: (cal, board) => all(events(cal), { privateExtendedProperty: `board=${board}`, maxResults: '2500' }),
    insert: (cal, body) => call(events(cal), 'POST', body),
    update: (cal, id, body) => call(`${events(cal)}/${encodeURIComponent(id)}`, 'PUT', body),
    remove: (cal, id) => call(`${events(cal)}/${encodeURIComponent(id)}`, 'DELETE'),
  };
}
