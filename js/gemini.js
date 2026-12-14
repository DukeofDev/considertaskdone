// Compréhension d'une dictée : Gemini avec la clé personnelle du visiteur, sinon repli local.
import { COLUMNS, UNASSIGNED, matchName } from './schema.js';
import { parseDue, formatDate, formatDateTime, addDays } from './dates.js';
import { t, getLang } from './i18n.js';
import { parseLocal, questions } from './quick.js';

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
    if (!value || value.toLowerCase() === 'null') continue;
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
    } else if (field === 'Participants') {
      // Un membre est ramené à son écriture exacte ; les autres noms sont gardés tels quels.
      out[field] = value.split(',').map((v) => v.trim()).filter(Boolean)
        .map((v) => matchName(v, choices['Assigné à']) ?? v).join(', ').slice(0, 200);
    } else out[field] = value.slice(0, field === 'Description' ? 2000 : 200);
  }
  if (out['Fréquence']) out['Récurrente ?'] = 'Oui';
  if (out['Fréquence du rappel']) out['Rappel ?'] = 'Oui';
  return out;
}

// Exemples construits avec les listes et les membres de la feuille : aucun nom écrit dans le code.
function examples(members, choices, now) {
  const tomorrow = addDays(formatDate(now), 1);
  const has = (field, value) => (choices[field].includes(value) ? value : null);
  const who = members[0];
  const english = getLang() === 'en';
  const list = english ? [
    [`Dentist appointment${who ? ` for ${who}` : ''} tomorrow at 10am, high priority, remind me the day before`, {
      'Tâche': `Dentist appointment${who ? ` for ${who}` : ''}`, 'Échéance': `${tomorrow} 10:00`, 'Priorité': has('Priorité', 'Haute'),
      'Type': has('Type', 'Rendez-vous'), 'Catégorie': has('Catégorie', 'Santé'), 'Rappel ?': 'Oui',
      'Fréquence du rappel': has('Fréquence du rappel', '1 jour avant'), 'Participants': who ?? null,
    }],
    [`${who ? `${who} has to take` : 'take'} out the bins tomorrow at 7pm, every week`, {
      'Tâche': 'Take out the bins', 'Échéance': `${tomorrow} 19:00`, 'Assigné à': who ?? null,
      'Récurrente ?': 'Oui', 'Fréquence': has('Fréquence', 'Hebdomadaire'), 'Catégorie': has('Catégorie', 'Maison'),
    }],
  ] : [
    [`RDV dentiste${who ? ` pour ${who}` : ''} demain 10h, priorité haute, rappelle-moi la veille`, {
      'Tâche': `Rendez-vous dentiste${who ? ` pour ${who}` : ''}`, 'Échéance': `${tomorrow} 10:00`, 'Priorité': has('Priorité', 'Haute'),
      'Type': has('Type', 'Rendez-vous'), 'Catégorie': has('Catégorie', 'Santé'), 'Rappel ?': 'Oui',
      'Fréquence du rappel': has('Fréquence du rappel', '1 jour avant'), 'Participants': who ?? null,
    }],
    [`${who ? `${who} doit sortir` : 'sortir'} les bacs demain à 19h, chaque semaine`, {
      'Tâche': 'Sortir les bacs', 'Échéance': `${tomorrow} 19:00`, 'Assigné à': who ?? null,
      'Récurrente ?': 'Oui', 'Fréquence': has('Fréquence', 'Hebdomadaire'), 'Catégorie': has('Catégorie', 'Maison'),
    }],
  ];
  return list.map(([phrase, out]) => `Exemple : ${JSON.stringify(phrase)}\n${JSON.stringify(out)}`).join('\n');
}

function prompt(text, choices, now) {
  const members = choices['Assigné à'].filter((n) => n !== UNASSIGNED);
  const weekday = now.toLocaleDateString('fr-CA', { weekday: 'long' });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const lists = [...LIST_FIELDS, 'Fréquence du rappel'].map((f) => `- ${f} : ${choices[f].join(' | ')}`).join('\n');
  const spoken = getLang() === 'en'
    ? `The phrase is dictated in English. Write « Tâche », « Description » and « Lieu » in English. Field names and list values stay exactly as listed below, in French (Haute = high, Basse = low, Rendez-vous = appointment, Santé = health, Courses = groceries, Finances = bills, Hebdomadaire = weekly, « 1 jour avant » = the day before).`
    : 'La phrase est dictée en français du Québec.';
  return `Tu remplis le formulaire d'une tâche à partir d'une phrase dictée.
${spoken}
Nous sommes ${weekday}, ${formatDateTime(now)} (fuseau ${zone}).
Membres : ${members.join(', ') || 'aucun'}

Réponds avec un objet JSON strict. Remplis CHAQUE champ que la phrase permet de déduire ; mets null aux autres. N'invente rien.
Règles :
- « Tâche » : titre court et propre, sans la date, la priorité ni le rappel.
- « Échéance » : AAAA-MM-JJ HH:MM (09:00 si aucune heure). Résous « demain », « lundi prochain » à partir de la date ci-dessus.
- « RDV » ou « rendez-vous » : Type = Rendez-vous ; sinon Type = null.
- « Priorité » : seulement si une urgence ou une importance est dite (« priorité haute », « urgent » = Haute ; « pas pressé » = Basse).
- « Catégorie » : déduite du sujet (dentiste, médecin = Santé ; épicerie = Courses ; facture = Finances).
- Rappel : « rappelle-moi la veille » = Rappel ? Oui et Fréquence du rappel « 1 jour avant ».
- Une personne qui doit faire la chose va dans « Assigné à ». Une personne concernée (« pour … », « avec … ») va dans « Participants ».
  Pour ces deux champs, écris les membres exactement comme dans la liste.
- « Fin de récurrence » : AAAA-MM-JJ.
Valeurs permises :
${lists}

${examples(members, choices, now)}

Phrase : ${JSON.stringify(text)}`;
}

// Les listes fermées sont imposées par le schéma. Tous les champs sont exigés, quitte à être nuls :
// un champ facultatif, Gemini le saute souvent même quand la phrase le donne.
function schema(choices) {
  const property = (f) => (LIST_FIELDS.includes(f)
    ? { type: 'STRING', format: 'enum', enum: choices[f], nullable: true }
    : { type: 'STRING', nullable: f !== 'Tâche' });
  return {
    type: 'OBJECT', properties: Object.fromEntries(FILLABLE.map((f) => [f, property(f)])),
    required: FILLABLE, propertyOrdering: FILLABLE,
  };
}

export async function interpret(text, { key, choices, now = new Date(), fetch: fetchFn = (...a) => fetch(...a), models = MODELS }) {
  const local = parseDue(text, now);
  const fallback = { 'Tâche': local.title, ...(local.due && { 'Échéance': local.due }) };
  // Sans Gemini, l'appareil fait de son mieux avec des mots-clés.
  const unsure = (date) => questions(text, { choices, now, lang: getLang(), date });
  const giveUp = (warning) => ({ source: 'local', fields: sanitize(parseLocal(text, { choices, now, lang: getLang() }), choices), questions: unsure(), warning });
  if (!key) return giveUp(t('Analyse faite sur ton appareil : vérifie les champs.'));

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt(text, choices, now) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema(choices) },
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
        const answer = json.candidates[0].content.parts[0].text;
        console.debug('Réponse Gemini', model, answer); // console du navigateur seulement
        const fields = sanitize(JSON.parse(answer), choices);
        return { source: 'gemini', fields: { ...fallback, ...fields }, questions: unsure(fields['Échéance']?.slice(0, 10)) };
      }
      if (status !== 404 && status !== 429 && status < 500) break;
    } catch {
      status = 0;
    }
  }
  if ([400, 401, 403].includes(status)) return giveUp(t('Clé Gemini refusée : vérifie-la dans les réglages.'));
  if (status === 429) return giveUp(t('Limite gratuite de Gemini atteinte : réessaie plus tard.'));
  return giveUp(t('Gemini est injoignable : analyse faite sur ton appareil.'));
}
