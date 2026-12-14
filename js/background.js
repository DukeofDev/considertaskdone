// Gestes faits sur le widget Android, appliqués sans écran (widget.html) avec les mêmes règles que l'appli.
// Entrée : WidgetHost.input() → { actions: [{ n, board, id, name, at }], board, token, updated, day }.
// Sortie : WidgetHost.done() ← { state, handled, pending, cancelAlarms, notice } ; state null : ne rien changer.
import { store } from './dom.js';
import { createStore } from './store.js';
import { createLocal, deviceDb } from './local.js';
import { sheetsApi } from './sheets.js';
import { sheetLanguage } from './sheetlang.js';
import { sessionKeeper } from './session.js';
import { identity } from './google.js';
import { changesFor, isOpen } from './actions.js';
import { desiredAlarms } from './alarms.js';
import { widgetState } from './widget.js';
import { UNASSIGNED } from './schema.js';

// Chaque geste ne s'applique que s'il a encore un sens : le rejouer ne fait rien.
const STILL_WANTED = {
  done: (task) => isOpen(task),
  reopen: (task) => task['Statut'] === 'Fait',
  postpone: (task, changes) => isOpen(task) && task['Échéance'].slice(0, 10) < changes['Échéance'].slice(0, 10),
  claim: (task) => isOpen(task) && (!task['Assigné à'] || task['Assigné à'] === UNASSIGNED),
};

async function run({ actions = [], board: shown = '', token = null, updated = '', day = '' }) {
  const out = { state: null, handled: [], pending: 0, cancelAlarms: [], notice: '' };
  let session = store.get('session');
  // Personne de connecté : les gestes n'ont plus de destinataire.
  if (!session) return { ...out, handled: actions.map((a) => a.n) };

  const { email } = session;
  const notices = [];
  const keeper = sessionKeeper({
    // Le téléphone a pu donner un jeton sans rien demander : la session n'est pas perdue.
    get: () => (token && session.lost ? { ...session, lost: false } : session),
    // Seul un renouvellement réussi est gardé : un échec ici ne doit pas déconnecter l'appli.
    set: (next) => {
      const renewed = next.token !== session.token;
      session = next;
      if (renewed && store.get('session')?.email === email) store.set('session', next);
    },
    renew: token ? async () => ({ token, ...await identity(token) }) : null,
  });
  const api = sheetLanguage(sheetsApi(keeper.token, keeper.fetch((...request) => fetch(...request))));
  const db = deviceDb();
  let at = new Date();
  let clock = () => new Date();
  const open = (id) => createLocal({
    remote: createStore(api, id, { email }), db, key: `${email}.${id}`, email, now: () => clock(), onNotice: (m) => notices.push(m),
  });

  const current = shown || store.get(`active.${email}`);
  const boards = new Set([current, ...actions.map((a) => a.board), ...store.get(`boards.${email}`, []).map((b) => b.id)].filter(Boolean));

  for (const id of boards) {
    const repo = open(id);
    const mine = actions.filter((a) => a.board === id);
    // Les autres tableaux ne comptent que s'il y reste quelque chose à envoyer.
    if (id !== current && !mine.length) {
      if (await repo.pending()) await repo.sync();
      out.pending += await repo.pending();
      continue;
    }
    const me = store.get(`me.${id}.${email}`);
    let view = await repo.cached();
    if (!me || !view) {
      out.handled.push(...mine.map((a) => a.n));
      continue;
    }
    const alarms = () => desiredAlarms(view.tasks, { me, board: id }).map((n) => n.id);
    const before = alarms();
    const reload = async () => {
      let fresh = true;
      try {
        await repo.load();
      } catch {
        fresh = false; // sans réseau ou sans jeton : on part de la copie de l'appareil
      }
      view = await repo.cached();
      return fresh;
    };

    if (mine.length) await reload(); // juger sur ce que les autres ont fait depuis
    for (const action of mine) {
      if (action.name === 'done') store.set(`ticked.${id}`, [...store.get(`ticked.${id}`, []), action.id].slice(-20));
      const task = view.tasks.find((x) => x['ID'] === action.id);
      at = new Date(action.at);
      const changes = task && view.canEdit && STILL_WANTED[action.name] && changesFor(action.name, task, me, at);
      if (changes && STILL_WANTED[action.name](task, changes)) {
        clock = () => at; // la signature porte l'heure du toucher (règle du plus récent)
        try {
          await repo.update(action.id, changes, { late: Date.now() - action.at > 60000 });
        } catch (error) {
          notices.push(error.message);
        }
        clock = () => new Date();
        view = await repo.cached();
      }
      out.handled.push(action.n);
    }

    const fresh = await reload();
    if (view.canEdit) {
      // Passage périodique sans geste : pas de message qui reviendrait toutes les 15 minutes.
      try { await repo.catchUp(); } catch (error) { if (mine.length) notices.push(error.message); }
      view = await repo.cached();
    }
    const after = new Set(alarms());
    out.cancelAlarms.push(...before.filter((n) => !after.has(n)));
    out.pending += view.pending;
    if (id !== current) continue;
    const state = widgetState(view.tasks, { me, now: new Date(), board: id, readOnly: !view.canEdit, ticked: store.get(`ticked.${id}`, []) });
    // La feuille n'a pas répondu : le widget garde l'heure de sa dernière vraie mise à jour.
    out.state = JSON.stringify(fresh ? state : { ...state, updated, day });
  }
  out.notice = notices.join('\n');
  return out;
}

const host = globalThis.WidgetHost;
if (host) {
  (async () => {
    let out;
    try {
      out = await run(JSON.parse(await host.input()));
    } catch (error) {
      // Rien n'est tenu pour traité : le téléphone réessaiera.
      console.warn(error);
      out = { state: null, handled: [], pending: 1, cancelAlarms: [], notice: '' };
    }
    host.done(JSON.stringify(out));
  })();
}
