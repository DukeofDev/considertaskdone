// Lecture et écriture d'un tableau. Les lignes se retrouvent par ID ; rien n'est jamais effacé.
import { COLUMNS, SIGNATURE_COLUMNS, TASKS_TAB, SCHEMA_TAB, BASE_CHOICES, rowToTask, taskToRow, nextId, parseChoices } from './schema.js';
import { formatDateTime } from './dates.js';

const col = (i) => String.fromCharCode(65 + i);
const at = (range) => `'${TASKS_TAB}'!${range}`;

export function createStore(api, sheetId, { email, now = () => new Date() }) {
  let queue = Promise.resolve();
  const serial = (job) => {
    const result = queue.then(job);
    queue = result.catch(() => {});
    return result;
  };

  function checkHeader(header = []) {
    if (!COLUMNS.every((c, i) => header[i] === c)) {
      throw new Error('Cette feuille n\'a pas les bonnes colonnes. Choisis une autre feuille ou crée un nouveau tableau.');
    }
    const extra = [header[21] ?? '', header[22] ?? ''];
    return {
      free: extra.every((v) => v === ''),
      signs: extra.every((v, i) => v === '' || v === SIGNATURE_COLUMNS[i]),
    };
  }

  // Ajoute les en-têtes de signature la première fois, seulement si V et W sont libres.
  async function prepare() {
    const rows = await api.get(sheetId, at('A1:W1'));
    const state = checkHeader(rows[0]);
    if (state.free) await api.update(sheetId, [{ range: at('V1:W1'), values: [SIGNATURE_COLUMNS] }]);
    return state.signs;
  }

  const readIds = async () => (await api.get(sheetId, at('A2:A'))).map((r) => r[0] ?? '');

  return {
    async load() {
      const rows = await api.get(sheetId, at('A1:W'));
      checkHeader(rows[0]);
      let choices = BASE_CHOICES;
      try {
        choices = parseChoices(await api.get(sheetId, `'${SCHEMA_TAB}'!A1:F200`));
      } catch (error) {
        if (error.status !== 400) throw error; // onglet Schéma absent : listes par défaut
      }
      const tasks = rows.slice(1).filter((r) => r[0]).map((r) => ({ ...rowToTask(r), createdBy: r[21] ?? '', modifiedBy: r[22] ?? '' }));
      return { tasks, choices };
    },

    // Ajoute un nom à la liste « Assigné à » pour que les autres puissent lui assigner des tâches.
    addPerson: (name) => serial(async () => {
      let rows;
      try {
        rows = await api.get(sheetId, `'${SCHEMA_TAB}'!A1:F200`);
      } catch (error) {
        if (error.status === 400) return; // pas d'onglet Schéma
        throw error;
      }
      const index = rows.findIndex((r) => r[0] === TASKS_TAB && r[1] === 'Assigné à');
      const names = parseChoices(rows)['Assigné à'];
      if (index < 0 || names.includes(name)) return;
      await api.update(sheetId, [{ range: `'${SCHEMA_TAB}'!F${index + 1}`, values: [[[...names, name].join(', ')]] }]);
    }),

    create: (draft) => serial(async () => {
      const signs = await prepare();
      const task = { ...draft, 'ID': nextId(await readIds()), 'Date de création': formatDateTime(now()) };
      const row = await api.append(sheetId, TASKS_TAB, signs ? [...taskToRow(task), email, ''] : taskToRow(task));
      // Ajout simultané par quelqu'un d'autre : la ligne arrivée en second prend un nouvel ID.
      for (let attempt = 0; attempt < 5; attempt++) {
        const ids = await readIds();
        if (ids.indexOf(task.ID) + 2 === row) break;
        task.ID = nextId(ids);
        await api.update(sheetId, [{ range: at(`A${row}`), values: [[task.ID]] }]);
      }
      return { ...task, createdBy: signs ? email : '', modifiedBy: '' };
    }),

    update: (id, changes) => serial(async () => {
      const signs = await prepare();
      const index = (await readIds()).indexOf(id);
      if (index < 0) throw new Error(`Tâche ${id} introuvable dans la feuille.`);
      const row = index + 2;
      const data = Object.entries(changes)
        .filter(([field]) => COLUMNS.indexOf(field) > 0)
        .map(([field, value]) => ({ range: at(`${col(COLUMNS.indexOf(field))}${row}`), values: [[value]] }));
      if (signs) data.push({ range: at(`W${row}`), values: [[`${email} · ${formatDateTime(now())}`]] });
      await api.update(sheetId, data);
    }),
  };
}
