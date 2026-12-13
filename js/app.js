import config from './config.js';
import { h, select, option, store } from './dom.js';
import { card, when } from './card.js';
import { taskForm } from './form.js';
import { peoplePanel } from './people.js';
import { createStore } from './store.js';
import { createLocal, deviceDb, memoryDb } from './local.js';
import { sheetsApi } from './sheets.js';
import { demoApi, DEMO_ME } from './demo.js';
import * as google_ from './google.js';
import { interpret } from './gemini.js';
import { syncMirror, calendarApi } from './mirror.js';
import { syncAlarms, cancelAlarms } from './alarms.js';
import * as views from './views.js';
import { changesFor, validate, defaults, REMEMBERED } from './actions.js';
import { COLUMNS, UNASSIGNED, BASE_CHOICES, TASKS_TAB, SCHEMA_TAB, templateSheets, matchName } from './schema.js';
import { formatDate, weekDays, addDays } from './dates.js';
import { THEMES, NEUTRAL } from './themes.js';
import { celebrate, softly } from './effects.js';

const demo = new URLSearchParams(location.search).has('demo');
const configured = Boolean(config.clientId && config.apiKey && config.appId);
const $ = (id) => document.getElementById(id);
const main = $('main'), dialog = $('dialog'), peopleBox = $('people'), toastBox = $('toast');

let session = demo ? null : store.get('session');
let api, board, repo, me;
let tasks = [], choices = BASE_CHOICES, readOnly = false;
let writes = 0, revision = 0;
let waiting = 0, unreachable = false; // changements pas encore envoyés ; dernière tentative sans réseau
const db = demo ? memoryDb() : deviceDb();
const ui = { tab: 'home', day: formatDate(new Date()), person: '', sort: 'due', showDone: false, query: '', pages: {} };

const signedIn = () => session && session.expires > Date.now();
const token = () => {
  if (signedIn()) return session.token;
  throw Object.assign(new Error('Ta connexion Google a expiré.'), { status: 401 });
};
// Jeton refusé avant son heure : la session est tenue pour expirée, ce qui fait proposer « Reconnecter ».
const googleApi = () => sheetsApi(token, async (...args) => {
  const response = await fetch(...args);
  if (response.status === 401 && session) {
    session = { ...session, expires: 0 };
    store.set('session', session);
    render();
  }
  return response;
});
const userKey = (name) => `${name}.${demo ? 'demo' : session.email}`;

// ---------- Thème ----------
function applyTheme() {
  const theme = THEMES.find((t) => t.id === store.get('theme')) ?? THEMES[0];
  const mode = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  for (const [k, v] of Object.entries({ ...NEUTRAL[mode], accent: theme[mode].accent, 'on-accent': theme[mode].onAccent })) {
    document.documentElement.style.setProperty(`--${k}`, v);
  }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
$('palette').addEventListener('click', () => {
  const panel = $('themes');
  panel.hidden = !panel.hidden;
});
$('themes').append(...THEMES.map((t) => h('button', { type: 'button', onclick: () => { store.set('theme', t.id); applyTheme(); } },
  h('i', { style: `background:linear-gradient(90deg,${t.light.accent} 50%,${t.dark.accent} 50%)` }), t.name)));

// ---------- Messages ----------
let toastTimer;
function toast(message, undo) {
  clearTimeout(toastTimer);
  toastBox.replaceChildren(h('span', {}, message), undo && h('button', { type: 'button', onclick: () => { toastBox.hidden = true; undo(); } }, 'Annuler') || '');
  toastBox.hidden = false;
  toastTimer = setTimeout(() => { toastBox.hidden = true; }, undo ? 5000 : 4000);
}

function openDialog(...content) {
  dialog.replaceChildren(...content);
  if (!dialog.open) dialog.showModal();
}
const closeDialog = () => dialog.close();

function friendly(error) {
  if (error.status === 401) return 'Ta connexion Google a expiré. Reconnecte-toi.';
  if (error.status === 403) return 'Google refuse : tu n\'as pas le droit de modifier cette feuille.';
  if (error.status === 404) return 'Feuille introuvable, ou pas partagée avec ce compte. Choisis-la de nouveau.';
  if (error instanceof TypeError) return 'Pas de réseau pour joindre Google.';
  return error.message;
}

// ---------- Alarmes du téléphone (appli Android seulement) ----------
const inApp = () => Boolean(window.Capacitor?.isNativePlatform?.());
const alarmsPlugin = () => (inApp() ? window.Capacitor.Plugins?.LocalNotifications : null);
let alarmQueue = Promise.resolve();

// Suit la copie de l'appareil : les tâches pas encore envoyées sonnent aussi.
function ring() {
  const plugin = alarmsPlugin();
  if (!plugin || demo) return;
  alarmQueue = alarmQueue
    .then(() => (board && session ? syncAlarms(plugin, tasks.map((t) => ({ ...t })), { me, board: board.id }) : null))
    .catch((error) => toast(`Alarmes non programmées. ${error.message}`));
}

async function silence() {
  const plugin = alarmsPlugin();
  if (!plugin) return;
  alarmQueue = alarmQueue.then(() => cancelAlarms(plugin)).catch(() => {});
  await alarmQueue;
}

// ---------- Miroir Google Agenda ----------
const mirrorOn = () => !demo && Boolean(session) && store.get(userKey('agenda'), false);
let mirrorQueue = Promise.resolve();

// Un passage à la fois ; chacun part de l'état le plus récent des tâches.
function mirror({ off = false } = {}) {
  ring();
  mirrorQueue = mirrorQueue.then(async () => {
    if (!repo || !signedIn() || !navigator.onLine || (!off && (unreachable || !mirrorOn() || !session.calendar))) return false;
    try {
      // L'agenda ne reçoit que ce que la feuille a déjà : les tâches en attente d'envoi attendront.
      return await syncMirror(calendarApi(token), {
        tasks: off ? [] : tasks.filter((t) => !t.queued && !t.pending).map((t) => ({ ...t })), me, board: board.id, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    } catch (error) {
      if (error instanceof TypeError) return false; // sans réseau : le prochain passage rattrapera
      // Un autre 403 (API non activée, quota) n'est pas un retrait d'accès : on montre son message.
      if (error.status === 401 || (error.status === 403 && /insufficient/i.test(error.message))) {
        // Accès retiré ou refusé : le reste de l'outil continue.
        session = { ...session, calendar: false };
        store.set('session', session);
        toast('Agenda : accès refusé. Réactive les rappels dans les réglages.');
      } else toast(`Agenda non mis à jour. ${error.message}`);
      return false;
    }
  });
  return mirrorQueue;
}

async function authorizeAgenda() {
  const next = await google_.signIn(config.clientId, { calendar: true });
  if (next.email !== session.email) throw new Error(`Choisis le même compte : ${session.email}.`);
  if (!next.calendar) throw new Error('Il faut cocher les accès à l\'agenda dans la fenêtre de Google.');
  session = next;
  store.set('session', session);
  store.set(userKey('agenda'), true);
  closeDialog();
  const result = await mirror();
  if (result) showMirrorResult(result);
}

// Reste affiché : il faut le lire pour savoir pourquoi rien ne sonne ou où trouver l'agenda.
function showMirrorResult({ total, silent }) {
  const s = (n) => (n > 1 ? 's' : '');
  openDialog(h('div', {},
    h('h2', {}, 'Agenda « ConsiderTaskDone » à jour'),
    h('p', {}, `${total} tâche${s(total)} copiée${s(total)}.`),
    silent > 0 && h('p', { className: 'banner' }, `${silent} sans rappel : ${silent > 1 ? 'elles ne sonneront pas' : 'elle ne sonnera pas'}. Pour être averti, mets « Rappel ? » à Oui dans la tâche.`),
    h('p', { className: 'hint' }, 'Sur ton téléphone, si tu ne le vois pas : ouvre Google Agenda, puis le menu, et coche l\'agenda « ConsiderTaskDone » sous ton compte.'),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'primary', onclick: closeDialog }, 'OK'))));
}

// Proposé une seule fois, au moment où ça sert : la première tâche à soi avec une date.
function offerAgenda(task) {
  if (demo || inApp() || !navigator.onLine || mirrorOn() || store.get(userKey('agendaOffered'), false)) return;
  if (!task['Échéance'] || task['Rappel ?'] !== 'Oui' || task['Assigné à'] !== me) return;
  store.set(userKey('agendaOffered'), true);
  explainAgenda(true);
}

// Écran d'explication avant la fenêtre de Google.
function explainAgenda(offered = false) {
  google_.preload().catch((e) => toast(e.message));
  openDialog(h('div', {},
    h('h2', {}, offered ? 'Veux-tu que ton téléphone te le rappelle ?' : 'Rappels par l\'agenda'),
    h('p', {}, 'L\'appli crée dans ton Google Agenda un agenda « ConsiderTaskDone » et y copie les tâches datées qui te sont assignées. Ton téléphone sonne alors pour les tâches où « Rappel ? » est à Oui.'),
    h('p', {}, 'Pour changer une tâche, fais-le ici : ce que tu modifies dans l\'agenda est remplacé. La mise à jour se fait quand l\'appli est ouverte.'),
    h('p', { className: 'hint' }, 'Google demandera de créer des agendas et de voir la liste des tiens (pour retrouver « ConsiderTaskDone »). Tes autres événements restent hors d\'accès.'),
    offered && h('p', { className: 'hint' }, 'Tu pourras aussi le faire plus tard dans ⚙️.'),
    h('div', { className: 'actions' },
      h('button', { type: 'button', className: 'ghost', onclick: closeDialog }, 'Plus tard'),
      h('button', { type: 'button', className: 'primary', id: 'authorize', onclick: (e) => busy(e.currentTarget, authorizeAgenda) }, 'Autoriser'))));
}

async function stopAgenda() {
  closeDialog();
  const removed = session.calendar && await mirror({ off: true });
  store.set(userKey('agenda'), null);
  toast(removed ? 'Rappels arrêtés, événements retirés' : 'Rappels arrêtés. Les événements déjà créés restent dans ton agenda.');
}

function agendaButtons() {
  if (inApp()) return []; // le téléphone sonne lui-même
  const active = mirrorOn() && session.calendar;
  return [
    !active && h('button', { type: 'button', className: 'ghost', id: 'agenda', onclick: () => explainAgenda() }, mirrorOn() ? '📅 Réactiver les rappels par l\'agenda' : '📅 Rappels par l\'agenda'),
    mirrorOn() && h('button', { type: 'button', className: 'ghost', id: 'agendaoff', onclick: stopAgenda }, 'Arrêter les rappels par l\'agenda'),
  ];
}

// ---------- Données ----------
function boardStore(id) {
  const email = demo ? 'demo@exemple' : session.email;
  return createLocal({ remote: createStore(api, id, { email }), db, key: `${email}.${id}`, email, onNotice: toast });
}

// Ce que l'écran montre. Sert à ne pas redessiner quand rien n'a changé.
let painted = '';
const stamp = () => JSON.stringify([tasks.map(({ pending, ...t }) => t), choices, waiting, unreachable, Boolean(signedIn()), readOnly]);

// Un redessin remplace les cartes : pendant qu'un doigt en tient une, il attend qu'il la lâche.
let held = false, later = false;
addEventListener('pointerdown', (e) => { held = Boolean(e.target.closest?.('.card')); }, true);
for (const end of ['pointerup', 'pointercancel', 'blur']) {
  addEventListener(end, () => {
    held = false;
    if (later) setTimeout(render);
  });
}

function show(data) {
  const before = [tasks, choices, waiting];
  tasks = data.tasks;
  choices = withMe(data.choices);
  waiting = data.pending;
  if (stamp() === painted) [tasks, choices, waiting] = before; // rien de neuf : mêmes objets, mêmes cartes
  else render();
}

// Reprend la copie de l'appareil, sauf si une modification est en train de se faire.
async function adopt() {
  const current = repo, asked = revision;
  const view = await current?.cached();
  if (view && current === repo && asked === revision && !writes) show(view);
}

async function refresh({ quiet = false } = {}) {
  if (!repo || writes) return null;
  const current = repo, asked = revision;
  try {
    const data = await current.load();
    if (asked !== revision || current !== repo) return null; // une modification est arrivée pendant la lecture
    unreachable = false;
    show(data);
    if (!quiet) toast('À jour');
    await catchUp();
    mirror();
    return data;
  } catch (error) {
    if (error instanceof TypeError) unreachable = true;
    if (!quiet || !(error instanceof TypeError || error.status === 401)) toast(friendly(error));
    await adopt();
    render();
    return null;
  }
}

// Les tâches récurrentes dont l'échéance est passée font apparaître la suivante, cochées ou non.
// Pas par write() : son rattrapage d'erreur relance refresh(), qui nous rappellerait en boucle.
async function catchUp() {
  if (readOnly) return;
  const current = repo;
  writes++;
  revision++;
  try {
    const created = await current.catchUp();
    if (created.length && current === repo) {
      tasks.push(...created);
      render();
    }
  } catch (error) {
    toast(`La prochaine tâche récurrente n'a pas été créée. ${friendly(error)}`);
  }
  writes--;
}

const withMe = (all) => (all['Assigné à'].includes(me) ? all : { ...all, 'Assigné à': [...all['Assigné à'], me] });

// Les membres se gèrent en ligne seulement ; les tâches, elles, attendent sur l'appareil.
function needsSignIn() {
  if (demo || signedIn()) return false;
  toast('Reconnecte-toi à Google pour gérer les membres.');
  return true;
}

async function reconnect() {
  const before = session?.email;
  session = await google_.signIn(config.clientId);
  store.set('session', session);
  if (session.email !== before || !repo) return start(); // autre compte, ou aucun tableau ouvert
  unreachable = false;
  await revalidate();
}

async function write(job) {
  writes++;
  revision++;
  try {
    await job();
  } catch (error) {
    if (error.status === 403) readOnly = true;
    toast(`Non enregistré. ${friendly(error)}`);
    writes--;
    await refresh({ quiet: true });
    return;
  }
  writes--;
  await adopt();
  if (!writes) mirror();
}

// Affiché tout de suite, synchronisé ensuite. Une tâche récurrente cochée fait apparaître la suivante.
function apply(task, changes, onNext) {
  Object.assign(task, changes);
  render();
  return write(async () => {
    const { created } = await repo.update(task['ID'], changes);
    if (!created) return;
    tasks.push(created);
    render();
    onNext?.(created);
  });
}

function act(action, task) {
  const changes = changesFor(action, task, me);
  const previous = Object.fromEntries(Object.keys(changes).map((k) => [k, task[k]]));
  const id = task['ID'];
  let next;
  const saved = apply(task, changes, (created) => { next = created; });
  const messages = { postpone: 'Reportée à demain', claim: 'C\'est à toi', cancel: 'Supprimée', reopen: 'Remise à faire' };
  let message = messages[action];
  if (action === 'done') message = celebrate();
  if (action === 'postpone') softly();
  const undo = () => apply(tasks.find((t) => t['ID'] === id) ?? task, previous);
  toast(message, undo);
  saved.then(() => next && toast(`${message} Prochaine : ${when(next['Échéance'])}`, undo));
}

function analyze(text) {
  return interpret(text, { key: store.get(userKey('key'), ''), choices });
}

const members = () => choices['Assigné à'].filter((n) => n !== UNASSIGNED);

// Deuxième fenêtre, par-dessus le formulaire : rien de ce qui est tapé n'est perdu.
function openMembers(form) {
  if (needsSignIn()) return;
  const draw = () => peopleBox.replaceChildren(peoplePanel({ names: members(), me, readOnly, save, onClose: () => peopleBox.close() }));
  async function save(change) {
    const before = members();
    let names;
    writes++;
    revision++;
    try {
      names = await repo.saveMember(change);
    } catch (error) {
      throw new Error(friendly(error));
    } finally {
      writes--;
    }
    choices = { ...choices, 'Assigné à': [UNASSIGNED, ...names] };
    const renamed = {};
    if (change.from != null && change.to != null) {
      const to = names[before.indexOf(change.from)];
      renamed[change.from] = to;
      for (const t of tasks) {
        if (t['Assigné à'] === change.from) t['Assigné à'] = to;
        t['Participants'] = t['Participants'].split(',').map((p) => renamed[p.trim()] ?? p.trim()).filter(Boolean).join(', ');
      }
      if (change.from === me) {
        me = to;
        if (!demo) store.set(userKey(`me.${board.id}`), me);
      }
    }
    draw();
    render();
    mirror(); // un membre renommé ou supprimé change qui sonne
    form?.setPeople(choices['Assigné à'], renamed);
  }
  draw();
  peopleBox.showModal();
}

function openForm(existing) {
  const lastKey = userKey(`last.${board.id}`);
  const last = { ...store.get(lastKey, {}) };
  if (!choices['Assigné à'].includes(last['Assigné à'])) delete last['Assigné à']; // membre supprimé ou renommé
  const task = existing ?? defaults(me, last);
  const form = taskForm({
    task, choices, analyze, editing: Boolean(existing), onClose: closeDialog, onMembers: () => openMembers(form),
    onSubmit: (values, initial) => {
      closeDialog();
      if (existing) {
        const typed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== initial[k]));
        if (!Object.keys(typed).length) return;
        const next = validate({ ...existing, ...typed }, me);
        const changes = Object.fromEntries(COLUMNS.filter((c) => next[c] !== existing[c]).map((c) => [c, next[c]]));
        let follow;
        apply(existing, changes, (created) => { follow = created; })
          .then(() => toast(follow ? `Enregistré. Prochaine : ${when(follow['Échéance'])}` : 'Enregistré'));
      } else {
        const draft = validate({ ...task, ...values, 'Créé par': me }, me);
        store.set(lastKey, Object.fromEntries(REMEMBERED.map((k) => [k, draft[k]])));
        const shown = { ...draft, 'ID': `nouveau-${Date.now()}`, pending: true };
        tasks.push(shown);
        render();
        write(async () => {
          Object.assign(shown, await repo.create(draft), { pending: false });
          render();
          toast(shown.queued ? 'Gardée sur l\'appareil, envoyée dès que possible.' : `Ajoutée : ${shown['ID']}`);
        });
        offerAgenda(draft);
      }
    },
  });
  openDialog(form);
}

function openDetail(task) {
  const link = /^https?:\/\//i.test(task['Lien']);
  openDialog(h('div', { className: 'detail' },
    h('h2', {}, task['Tâche']),
    h('dl', {}, COLUMNS.flatMap((c) => [h('dt', {}, c), h('dd', {}, c === 'ID' && task.queued ? 'En attente d\'envoi' : c === 'Lien' && link ? h('a', { href: task[c], target: '_blank', rel: 'noopener noreferrer' }, task[c]) : task[c] || '—')])),
    task.createdBy && h('p', { className: 'hint' }, `Créée par le compte ${task.createdBy}`),
    task.modifiedBy && h('p', { className: 'hint' }, `Dernière modification : ${task.modifiedBy}`),
    h('div', { className: 'actions' },
      h('button', { type: 'button', className: 'ghost', onclick: closeDialog }, 'Fermer'),
      !readOnly && !task.pending && task['Statut'] !== 'Annulé' && h('button', { type: 'button', className: 'ghost danger', onclick: () => { closeDialog(); act('cancel', task); } }, 'Supprimer'),
      !readOnly && !task.pending && h('button', { type: 'button', className: 'primary', onclick: () => openForm(task) }, 'Modifier'))));
}

// ---------- Vues ----------
function section(key, label, list, { late = false, empty = '' } = {}) {
  if (!list.length && !empty) return null;
  const { items, page, pages } = views.paginate(list, ui.pages[key] ?? 1);
  const go = (p) => { ui.pages[key] = p; render(); };
  return h('section', { className: late ? 'late' : '', 'data-section': key },
    h('h2', {}, label, h('small', {}, String(list.length))),
    items.map((t) => card(t, { me, late, readOnly, onAction: act, onDetail: openDetail })),
    !list.length && h('p', { className: 'hint' }, empty),
    pages > 1 && h('nav', { className: 'pager' },
      h('button', { type: 'button', disabled: page === 1, onclick: () => go(page - 1) }, 'Précédent'),
      h('span', {}, `Page ${page} sur ${pages}`),
      h('button', { type: 'button', disabled: page === pages, onclick: () => go(page + 1) }, 'Suivant')));
}

function calendar() {
  const today = formatDate(new Date());
  const move = (n) => { ui.day = addDays(ui.day, n); render(); };
  return h('div', { className: 'week' },
    h('button', { type: 'button', 'aria-label': 'Semaine précédente', onclick: () => move(-7) }, '‹'),
    weekDays(ui.day).map((iso) => {
      const count = views.onDay(tasks, iso).filter((t) => t['Statut'] !== 'Fait').length;
      const d = new Date(`${iso}T12:00`);
      return h('button', {
        type: 'button', 'data-day': iso, className: [iso === ui.day && 'selected', iso === today && 'today'].filter(Boolean).join(' '),
        'aria-label': `${when(iso)}, ${count} à faire`, onclick: () => { ui.day = iso; render(); },
      }, h('span', {}, d.toLocaleDateString('fr-CA', { weekday: 'narrow' })), h('b', {}, String(d.getDate())), h('i', {}, count ? '•' : ''));
    }),
    h('button', { type: 'button', 'aria-label': 'Semaine suivante', onclick: () => move(7) }, '›'));
}

function renderHome() {
  const view = views.home(tasks, me);
  return [
    calendar(),
    section('day', ui.day === formatDate(new Date()) ? 'Aujourd\'hui' : when(ui.day), views.onDay(tasks, ui.day), { empty: 'Rien de prévu.' }),
    section('overdue', 'En retard', view.overdue, { late: true }),
    section('mine', 'Mes tâches', view.tasks, { empty: 'Rien pour toi. Profites-en.' }),
    section('appointments', 'Rendez-vous', view.appointments),
    section('unassigned', 'Non assigné', view.unassigned),
    // Une tâche cochée reste à l'écran (sauf si le jour affiché la montre déjà).
    section('done', 'Faites aujourd\'hui', view.done.filter((t) => !t['Échéance'].startsWith(ui.day))),
  ];
}

function renderAll() {
  const people = [...new Set([...choices['Assigné à'], ...tasks.map((t) => t['Assigné à']).filter(Boolean)])]; // anciens membres compris
  const list = views.sort(views.filter(tasks, ui), ui.sort);
  const change = (key, value) => { ui[key] = value; ui.pages = {}; render(); };
  const sorts = { due: 'Échéance', priority: 'Priorité', person: 'Personne', category: 'Catégorie' };
  return [
    h('div', { className: 'filters' },
      h('label', {}, 'Personne', h('select', { onchange: (e) => change('person', e.target.value) }, option('', 'Tous', !ui.person), people.map((p) => option(p, p, p === ui.person)))),
      h('label', {}, 'Trier par', h('select', { onchange: (e) => change('sort', e.target.value) }, Object.entries(sorts).map(([v, l]) => option(v, l, v === ui.sort)))),
      h('label', { className: 'inline' }, h('input', { type: 'checkbox', checked: ui.showDone, onchange: (e) => change('showDone', e.target.checked) }), 'Terminées')),
    section('allTasks', 'Tâches', list.filter((t) => t['Type'] !== 'Rendez-vous'), { empty: 'Aucune tâche.' }),
    section('allAppointments', 'Rendez-vous', list.filter((t) => t['Type'] === 'Rendez-vous'), { empty: 'Aucun rendez-vous.' }),
  ];
}

function renderSearch() {
  const results = h('div', {});
  const fill = () => results.replaceChildren(...[section('search', 'Résultats', views.search(tasks, ui.query), { empty: ui.query ? 'Rien trouvé.' : 'Écris un mot.' })]);
  fill();
  return [h('input', { type: 'search', id: 'query', placeholder: 'Chercher…', 'aria-label': 'Chercher', value: ui.query, oninput: (e) => { ui.query = e.target.value; ui.pages.search = 1; fill(); } }), results];
}

function syncBanner() {
  if (demo) return null;
  const count = waiting ? `${waiting} changement${waiting > 1 ? 's' : ''} en attente d'envoi.` : '';
  if (!signedIn()) {
    if (navigator.onLine) google_.preload().catch(() => {});
    return h('p', { className: 'banner' }, `Ta connexion Google a expiré. ${count} `,
      h('button', { type: 'button', className: 'link', id: 'signin', onclick: (e) => busy(e.currentTarget, reconnect) }, 'Reconnecter'));
  }
  if (unreachable || !navigator.onLine) return h('p', { className: 'banner' }, `Hors ligne. Continue : tout partira au retour du réseau. ${count}`);
  return count && h('p', { className: 'banner' }, count);
}

function render() {
  if (!repo) return;
  if (ui.tab === 'search' && $('query') === document.activeElement) return;
  later = held;
  if (held) return;
  painted = stamp();
  const content = { home: renderHome, all: renderAll, search: renderSearch }[ui.tab]();
  main.replaceChildren(...[
    demo && h('p', { className: 'banner' }, 'Mode démo : données fictives, rien n\'est envoyé à Google.'),
    readOnly && h('p', { className: 'banner' }, 'Lecture seule : cette feuille t\'est partagée sans droit de modification.'),
    syncBanner(),
    ...content,
  ].filter(Boolean));
  $('add').hidden = readOnly;
  for (const b of $('tabs').children) b.setAttribute('aria-current', String(b.dataset.tab === ui.tab));
}

// ---------- Écrans de départ ----------
function chrome(visible) {
  for (const id of ['tabs', 'add', 'settings', 'refresh']) $(id).hidden = !visible;
}

function screen(...content) {
  repo = null;
  chrome(false);
  $('boardname').textContent = 'ConsiderTaskDone';
  main.replaceChildren(h('div', { className: 'welcome' }, ...content.filter(Boolean)));
}

async function busy(button, job) {
  button.disabled = true;
  try { await job(); } catch (error) { toast(friendly(error)); }
  button.disabled = false;
}

function showWelcome(message) {
  if (configured) google_.preload().catch((e) => toast(e.message));
  screen(
    h('h1', {}, 'ConsiderTaskDone'),
    h('p', {}, 'Tes tâches dans ta propre feuille Google. Partage la feuille pour la partager avec d\'autres.'),
    message && h('p', { className: 'banner' }, message),
    configured
      ? h('button', { type: 'button', className: 'primary', id: 'signin', onclick: (e) => busy(e.currentTarget, async () => {
        session = await google_.signIn(config.clientId);
        store.set('session', session);
        await start();
      }) }, 'Se connecter avec Google')
      : h('p', { className: 'banner' }, 'La connexion Google n\'est pas encore configurée (voir le README, étapes 1 et 2).'),
    h('a', { href: '?demo', className: 'ghost button' }, 'Essayer la démo'));
}

function remember(entry) {
  const list = [entry, ...store.get(userKey('boards'), []).filter((b) => b.id !== entry.id)].slice(0, 8);
  store.set(userKey('boards'), list);
  store.set(userKey('active'), entry.id);
}

function showBoards() {
  const known = store.get(userKey('boards'), []);
  if (!signedIn()) google_.preload().catch(() => {});
  screen(
    h('h1', {}, 'Choisir un tableau'),
    h('p', {}, `Connecté : ${session.email}`),
    !signedIn() && h('button', { type: 'button', className: 'primary', id: 'signin', onclick: (e) => busy(e.currentTarget, reconnect) }, 'Reconnecter'),
    ...known.map((b) => h('button', { type: 'button', className: 'ghost', onclick: (e) => busy(e.currentTarget, () => openBoard(b.id)) }, b.title)),
    h('button', { type: 'button', className: 'primary', id: 'create', onclick: (e) => busy(e.currentTarget, async () => {
      const t = templateSheets(session.name || 'Moi');
      const id = await api.create('ConsiderTaskDone', { [TASKS_TAB]: t.tasks, [SCHEMA_TAB]: t.schema });
      await openBoard(id);
    }) }, 'Créer mon tableau'),
    h('button', { type: 'button', className: 'ghost', id: 'pick', onclick: (e) => busy(e.currentTarget, async () => {
      const chosen = inApp() ? await chooseSheet() : await google_.pickSheet(config, token());
      if (chosen) await openBoard(chosen.id);
    }) }, 'Choisir une feuille (la mienne ou partagée)'),
    h('button', { type: 'button', className: 'link', onclick: signOut }, 'Se déconnecter'));
}

// Sans le sélecteur web de Google : la liste des feuilles que l'appli peut voir.
async function chooseSheet() {
  const sheets = await google_.listSheets(token());
  return new Promise((resolve) => {
    const answer = (sheet) => { resolve(sheet); closeDialog(); };
    openDialog(h('div', {},
      h('h2', {}, 'Choisir une feuille'),
      !sheets.length && h('p', {}, 'Aucune feuille pour l\'instant. Ouvre-la une première fois sur le site, ou crée ton tableau ici.'),
      ...sheets.map((sheet) => h('button', { type: 'button', className: 'ghost', onclick: () => answer(sheet) }, sheet.title)),
      h('div', { className: 'actions' }, h('button', { type: 'button', className: 'ghost', onclick: () => answer(null) }, 'Fermer'))));
    dialog.addEventListener('close', () => resolve(null), { once: true });
  });
}

function confirmLoss(count) {
  return new Promise((resolve) => {
    const answer = (yes) => { resolve(yes); closeDialog(); };
    openDialog(h('div', {},
      h('h2', {}, 'Se déconnecter ?'),
      h('p', {}, `${count > 1 ? `${count} changements ne sont` : 'Un changement n\'est'} pas encore envoyé${count > 1 ? 's' : ''} à Google et sera perdu.`),
      h('div', { className: 'actions' },
        h('button', { type: 'button', className: 'ghost', onclick: () => answer(false) }, 'Annuler'),
        h('button', { type: 'button', className: 'ghost danger', onclick: () => answer(true) }, 'Se déconnecter quand même'))));
    dialog.addEventListener('close', () => resolve(false), { once: true });
  });
}

// La copie locale part avec la session.
async function signOut() {
  const stores = demo ? [] : store.get(userKey('boards'), []).map((b) => boardStore(b.id));
  const lost = (await Promise.all(stores.map((s) => s.pending()))).reduce((a, b) => a + b, 0);
  if (lost && !await confirmLoss(lost)) return;
  await Promise.all(stores.map((s) => s.clear()));
  store.set('session', null);
  session = null;
  await silence();
  closeDialog();
  showWelcome();
}

function askIdentity(names) {
  return new Promise((resolve) => {
    const known = select('known', [...names, 'Autre nom'], names[0]);
    const other = h('input', { name: 'other', value: session?.name ?? '', 'aria-label': 'Ton nom' });
    screen(
      h('h1', {}, 'Dans cette feuille, qui es-tu ?'),
      h('p', {}, 'Ce nom apparaît dans « Créé par » et sert à trouver tes tâches.'),
      known, h('label', {}, 'Si tu choisis « Autre nom »', other),
      h('button', { type: 'button', className: 'primary', id: 'identity', onclick: () => resolve(known.value === 'Autre nom' ? other.value.trim() || 'Moi' : known.value) }, 'Continuer'));
  });
}

function showBoard(id, candidate, { title, canEdit }, data) {
  board = { id, title };
  repo = candidate;
  readOnly = !canEdit;
  ui.pages = {};
  $('boardname').textContent = title;
  chrome(true);
  tasks = data.tasks;
  choices = withMe(data.choices);
  waiting = data.pending;
  render();
}

// Après un affichage depuis l'appareil : droits, contenu et identité vérifiés auprès de Google.
async function revalidate() {
  const current = repo;
  if (!current) return;
  if (!demo && !signedIn()) return render();
  try {
    const info = await api.info(board.id);
    if (current !== repo) return;
    board = { id: board.id, title: info.title };
    readOnly = !info.canEdit;
    $('boardname').textContent = info.title;
    await current.remember(info);
    const data = await refresh({ quiet: true });
    if (!data || current !== repo || readOnly) return;
    const names = data.choices['Assigné à'].filter((n) => n !== UNASSIGNED);
    if (names.length && !names.includes(me)) { // nom retiré de la liste ailleurs : on redemande
      store.set(userKey(`me.${board.id}`), null);
      await openBoard(board.id);
    }
  } catch (error) {
    if (current !== repo) return;
    if (error.status === 403 || error.status === 404) {
      if (!await current.pending()) await current.clear();
      showBoards();
      return toast(friendly(error));
    }
    if (error instanceof TypeError) unreachable = true;
    else if (error.status !== 401) toast(friendly(error));
    render();
  }
}

async function openBoard(id) {
  const candidate = boardStore(id);
  const saved = demo ? DEMO_ME : store.get(userKey(`me.${id}`));
  const cached = await candidate.cached();
  if (cached && saved) {
    // La copie de l'appareil s'affiche tout de suite ; Google est consulté ensuite.
    me = saved;
    if (!demo) remember({ id, title: cached.title });
    showBoard(id, candidate, cached, cached);
    revalidate().catch((e) => toast(friendly(e)));
    return;
  }

  const info = await api.info(id);
  const data = await candidate.load(); // vérifie les colonnes avant de retenir la feuille
  const names = data.choices['Assigné à'].filter((n) => n !== UNASSIGNED);
  // Un nom retiré de la liste ailleurs n'est pas rajouté en silence : on redemande.
  const known = saved && (!names.length || names.includes(saved) || !info.canEdit) ? saved : null;
  me = known ?? matchName(session?.name, names);
  if (!me) me = (await askIdentity(names)).replaceAll(',', ' ');
  if (!demo) {
    store.set(userKey(`me.${id}`), me);
    remember({ id, title: info.title });
    if (info.canEdit && me !== saved) await candidate.addPerson(me); // à la première visite seulement
  }

  await candidate.remember(info);
  showBoard(id, candidate, info, data);
  await catchUp();
  mirror();
}

function openSettings() {
  const key = h('input', { type: 'password', value: store.get(userKey('key'), ''), placeholder: 'Colle ta clé ici', autocomplete: 'off', id: 'key' });
  openDialog(h('div', {},
    h('h2', {}, 'Réglages'),
    h('label', {}, h('span', {}, 'Clé Gemini (gratuite)'), key),
    h('p', { className: 'hint' }, 'Gardée dans ce navigateur seulement. ',
      h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener noreferrer' }, 'Obtenir une clé')),
    h('button', { type: 'button', className: 'ghost', onclick: () => openMembers() }, '👥 Membres'),
    !demo && h('div', { className: 'stack' },
      h('p', {}, `${session.email} — tu es « ${me} »`),
      ...agendaButtons(),
      h('a', { className: 'ghost button', href: `https://docs.google.com/spreadsheets/d/${board.id}/edit`, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir la feuille Google (pour la partager)'),
      h('button', { type: 'button', className: 'ghost', onclick: () => { closeDialog(); store.set(userKey('active'), null); showBoards(); } }, 'Changer de tableau'),
      h('button', { type: 'button', className: 'ghost', onclick: () => { closeDialog(); changeIdentity(); } }, 'Changer qui je suis'),
      h('button', { type: 'button', className: 'ghost', onclick: signOut }, 'Se déconnecter')),
    h('div', { className: 'actions' }, h('button', { type: 'button', className: 'primary', id: 'savekey', onclick: () => {
      store.set(userKey('key'), key.value.trim() || null);
      closeDialog();
      toast('Réglages enregistrés');
    } }, 'Enregistrer'))));
}

// Sans réseau, le nom d'avant est remis : le tableau doit rester lisible.
function changeIdentity() {
  const key = userKey(`me.${board.id}`);
  const before = store.get(key);
  store.set(key, null);
  openBoard(board.id).catch((e) => { store.set(key, before); toast(friendly(e)); });
}

// Tirer vers le bas pour actualiser.
let pullFrom = null;
addEventListener('touchstart', (e) => { pullFrom = scrollY === 0 && !dialog.open ? e.touches[0].clientY : null; }, { passive: true });
addEventListener('touchend', (e) => { if (pullFrom != null && e.changedTouches[0].clientY - pullFrom > 110) refresh(); pullFrom = null; }, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !dialog.open) refresh({ quiet: true }); });

// Évite de fermer la page pendant qu'un changement part vers Google.
addEventListener('beforeunload', (e) => { if (writes && !demo) e.preventDefault(); });

$('add').addEventListener('click', () => openForm());
$('settings').addEventListener('click', openSettings);
$('refresh').addEventListener('click', () => refresh());
$('tabs').addEventListener('click', (e) => {
  if (!e.target.dataset.tab) return;
  ui.tab = e.target.dataset.tab;
  ui.pages = {};
  render();
  scrollTo(0, 0);
});

async function start() {
  if (demo) {
    api = demoApi();
    return openBoard('demo');
  }
  if (!session) return showWelcome('');
  api = googleApi();
  const expired = 'Ta connexion a expiré. Reconnecte-toi.';
  const active = store.get(userKey('active'));
  if (!active) return signedIn() ? showBoards() : showWelcome(expired);
  try {
    await openBoard(active); // depuis la copie de l'appareil, même sans réseau ni connexion
  } catch (error) {
    if (!signedIn()) return showWelcome(expired);
    showBoards();
    toast(friendly(error));
  }
}

addEventListener('online', () => { unreachable = false; refresh({ quiet: true }); });
addEventListener('offline', () => render());
// Google débordé ou réseau capricieux : on réessaie tant que quelque chose attend.
setInterval(() => { if (waiting && navigator.onLine && signedIn() && !dialog.open && !document.hidden) refresh({ quiet: true }); }, 30e3);
if (!inApp()) navigator.serviceWorker?.register('sw.js').catch(() => {}); // l'appli a déjà ses fichiers

applyTheme();
start();
