// Compréhension d'une dictée : Gemini avec la clé personnelle du visiteur, sinon repli local.
import { COLUMNS, UNASSIGNED, matchName } from './schema.js';
import { parseDue, formatDateTime } from './dates.js';

export const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];

const LIST_FIELDS = ['Assigné à', 'Récurrente ?', 'Fréquence', 'Rappel ?', 'Type', 'Priorité', 'Catégorie'];
const TEXT_FIELDS = ['Tâche', 'Description', 'Lieu', 'Participants'];
const FILLABLE = [...TEXT_FIELDS, ...LIST_FIELDS, 'Échéance', 'Fréquence du rappel', 'Durée estimée (min)', 'Lien', 'Fin de récurrence'];

const realDate = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?: ([01]\d|2[0-3]):[0-5]\d)?$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1;
};

export function sanitize(raw, choices) {
  const out = {};
  const pick = (value, list) => (value === UNASSIGNED ? list.find((x) => x === value) : matchName(value, list));
  for (const field of COLUMNS.filter((c) => FILLABLE.includes(c))) {
    const value = String(raw?.[field] ?? '').trim();
    if (!value) continue;
    if (LIST_FIELDS.includes(field)) {
      const found = pick(value, choices[field]);
      if (found) out[field] = found;
    } else if (field === 'Fréquence du rappel') {
      const found = value.split(',').map((v) => pick(v.trim(), choices[field])).filter(Boolean);
      if (found.length) out[field] = found.join(', ');
    } else if (field === 'Échéance') {
      if (value.length === 16 && realDate(value)) out[field] = value;
    } else if (field === 'Fin de récurrence') {
      if (value.length === 10 && realDate(value)) out[field] = value;
    } else if (field === 'Durée estimée (min)') {
      if (/^\d{1,4}$/.test(value)) out[field] = value;
    } else if (field === 'Lien') {
      if (/^https?:\/\/\S+$/i.test(value)) out[field] = value;
    } else out[field] = value.slice(0, field === 'Description' ? 2000 : 200);
  }
  if (out['Fréquence']) out['Récurrente ?'] = 'Oui';
  if (out['Fréquence du rappel']) out['Rappel ?'] = 'Oui';
  return out;
}

function prompt(text, choices, now) {
  const weekday = now.toLocaleDateString('fr-CA', { weekday: 'long' });
  const lists = [...LIST_FIELDS, 'Fréquence du rappel'].map((f) => `- ${f} : ${choices[f].join(' | ')}`).join('\n');
  return `Tu remplis le formulaire d'une tâche à partir d'une phrase dictée en français du Québec.
Nous sommes ${weekday}, ${formatDateTime(now)}.
Réponds avec un objet JSON. N'inclus que les champs que la phrase mentionne ; n'invente rien.
« Tâche » est un titre court avec un verbe, sans la date ni l'assignation.
« Échéance » au format AAAA-MM-JJ HH:MM (09:00 si aucune heure). « Fin de récurrence » au format AAAA-MM-JJ.
Valeurs permises :
${lists}
Phrase : ${JSON.stringify(text)}`;
}

const schema = {
  type: 'OBJECT',
  properties: Object.fromEntries(FILLABLE.map((f) => [f, { type: 'STRING' }])),
  required: ['Tâche'],
};

export async function interpret(text, { key, choices, now = new Date(), fetch: fetchFn = (...a) => fetch(...a), models = MODELS }) {
  const local = parseDue(text, now);
  const fallback = { 'Tâche': local.title, ...(local.due && { 'Échéance': local.due }) };
  const giveUp = (warning) => ({ source: 'local', fields: fallback, warning });
  if (!key) return giveUp('Sans clé Gemini, seuls le titre et la date sont compris.');

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt(text, choices, now) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema },
  });
  let status = 0;
  for (const model of models) {
    try {
      const response = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body,
      });
      status = response.status;
      if (response.ok) {
        const json = await response.json();
        const fields = sanitize(JSON.parse(json.candidates[0].content.parts[0].text), choices);
        return { source: 'gemini', fields: { ...fallback, ...fields } };
      }
      if (status !== 404 && status !== 429 && status < 500) break;
    } catch {
      status = 0;
    }
  }
  if ([400, 401, 403].includes(status)) return giveUp('Clé Gemini refusée : vérifie-la dans les réglages.');
  if (status === 429) return giveUp('Limite gratuite de Gemini atteinte : réessaie plus tard.');
  return giveUp('Gemini est injoignable : seuls le titre et la date sont compris.');
}
