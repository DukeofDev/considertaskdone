// Dates en texte « AAAA-MM-JJ HH:MM » et repli local pour les échéances dictées, en français ou en anglais.
import { getLang } from './i18n.js';

const pad = (n) => String(n).padStart(2, '0');
export const formatDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const formatDateTime = (d) => `${formatDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const shift = (d, days) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

export const addDays = (iso, n) => formatDate(shift(toDate(iso), n));

const STEPS = { 'Quotidienne': [0, 1], 'Hebdomadaire': [0, 7], 'Toutes les 2 semaines': [0, 14], 'Mensuelle': [1, 0], 'Annuelle': [12, 0] };

// Prochaine échéance, calculée depuis l'échéance prévue (jamais la date de complétion).
export function nextOccurrence(due, frequency) {
  const m = /^(\d{4}-\d{2}-\d{2})( \d{2}:\d{2})?$/.exec(due);
  const step = STEPS[frequency];
  if (!m || !step) return '';
  const [months, days] = step;
  if (days) return `${addDays(m[1], days)}${m[2] ?? ''}`;
  const d = toDate(m[1]);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate(); // 31 janvier → 28 février
  return `${formatDate(new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), lastDay)))}${m[2] ?? ''}`;
}

// Sans heure, une échéance ne passe qu'après sa journée.
export const hasPassed = (due, now) => due < (due.length > 10 ? formatDateTime(now) : formatDate(now));

// Première occurrence après `due` qui n'est pas déjà passée : les occurrences manquées ne s'empilent pas.
export function upcomingOccurrence(due, frequency, now = new Date()) {
  let next = nextOccurrence(due, frequency);
  while (next && hasPassed(next, now)) next = nextOccurrence(next, frequency);
  return next;
}

// `other` tombe-t-elle sur une des dates suivantes de la série partie de `due` ?
export function isLaterOccurrence(due, frequency, other) {
  const day = other.slice(0, 10);
  let next = nextOccurrence(due, frequency);
  while (next && next.slice(0, 10) < day) next = nextOccurrence(next, frequency);
  return day !== '' && next.slice(0, 10) === day;
}

export function weekDays(iso) {
  const d = toDate(iso);
  const monday = shift(d, -((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => formatDate(shift(monday, i)));
}

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const NUMBERS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const EN_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const EN_NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

// \b ne comprend pas les accents : on borne avec des classes Unicode.
const re = (body) => new RegExp(`(?<![\\p{L}\\d])(?:${body})(?![\\p{L}\\d])`, 'iu');

function validDate(y, m, d) {
  const date = new Date(y, m, d);
  return date.getMonth() === m && date.getDate() === d ? date : null;
}

// « 3 mars » sans année : la prochaine fois que cette date arrive.
function dayOfYear(month, day, year, now, today) {
  const date = validDate(year ? +year : now.getFullYear(), month, day);
  return date && !year && date < today ? validDate(now.getFullYear() + 1, month, day) : date;
}

const nextWeekday = (now, day) => shift(now, (day - now.getDay() + 7) % 7 || 7);

function french(take, now, today) {
  let date = null, time = null, m;
  if ((m = take(re('(?:le )?(\\d{4})-(\\d{2})-(\\d{2})')))) date = validDate(+m[1], +m[2] - 1, +m[3]);
  else if ((m = take(re(`(?:le )?(\\d{1,2}|1er) (${MONTHS.join('|')})(?: (\\d{4}))?`)))) {
    date = dayOfYear(MONTHS.indexOf(m[2].toLowerCase()), parseInt(m[1], 10), m[3], now, today);
  } else if (take(re('après[- ]demain'))) date = shift(now, 2);
  else if (take(re('demain'))) date = shift(now, 1);
  else if (take(re('aujourd[\'’]hui'))) { date = today; time = [17, 0]; }
  else if (take(re('ce soir'))) { date = today; time = [19, 0]; }
  else if ((m = take(re(`dans (\\d+|${Object.keys(NUMBERS).join('|')}) (jours?|semaines?)`)))) {
    const n = NUMBERS[m[1].toLowerCase()] ?? +m[1];
    date = shift(now, n * (m[2].toLowerCase().startsWith('s') ? 7 : 1));
  } else if ((m = take(re(`(${DAYS.join('|')})(?: prochain)?`)))) date = nextWeekday(now, DAYS.indexOf(m[1].toLowerCase()));

  if ((m = take(re('(?:à )?(\\d{1,2}) ?(?:h|:) ?([0-5]\\d)?')))) {
    if (+m[1] < 24) time = [+m[1], +(m[2] ?? 0)];
  } else if (take(re('(?:à )?midi'))) time = [12, 0];
  else if (take(re('(?:à )?minuit'))) time = [0, 0];
  return { date, time };
}

function english(take, now, today) {
  let date = null, time = null, m;
  const months = EN_MONTHS.join('|'), ordinal = '(\\d{1,2})(?:st|nd|rd|th)?';
  if ((m = take(re('(?:on )?(\\d{4})-(\\d{2})-(\\d{2})')))) date = validDate(+m[1], +m[2] - 1, +m[3]);
  else if ((m = take(re(`(?:on )?(${months}) ${ordinal}(?:,? (\\d{4}))?`)))) {
    date = dayOfYear(EN_MONTHS.indexOf(m[1].toLowerCase()), +m[2], m[3], now, today);
  } else if ((m = take(re(`(?:on )?(?:the )?${ordinal}(?: of)? (${months})(?:,? (\\d{4}))?`)))) {
    date = dayOfYear(EN_MONTHS.indexOf(m[2].toLowerCase()), +m[1], m[3], now, today);
  } else if (take(re('(?:the )?day after tomorrow'))) date = shift(now, 2);
  else if (take(re('tomorrow'))) date = shift(now, 1);
  else if (take(re('today'))) { date = today; time = [17, 0]; }
  else if (take(re('tonight'))) { date = today; time = [19, 0]; }
  else if ((m = take(re(`in (\\d+|${Object.keys(EN_NUMBERS).join('|')}) (days?|weeks?)`)))) {
    const n = EN_NUMBERS[m[1].toLowerCase()] ?? +m[1];
    date = shift(now, n * (m[2].toLowerCase().startsWith('w') ? 7 : 1));
  } else if ((m = take(re(`(?:on )?(?:next )?(${EN_DAYS.join('|')})`)))) date = nextWeekday(now, EN_DAYS.indexOf(m[1].toLowerCase()));

  if ((m = take(re('(?:at )?(\\d{1,2})(?::([0-5]\\d))? ?([ap])\\.?m\\.?')))) {
    if (+m[1] >= 1 && +m[1] <= 12) time = [(+m[1] % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0), +(m[2] ?? 0)];
  } else if ((m = take(re('at (\\d{1,2})(?::([0-5]\\d))?'))) || (m = take(re('(\\d{1,2}):([0-5]\\d)')))) {
    if (+m[1] < 24) time = [+m[1], +(m[2] ?? 0)];
  } else if (take(re('(?:at )?noon'))) time = [12, 0];
  else if (take(re('(?:at )?midnight'))) time = [0, 0];
  return { date, time };
}

export function parseDue(text, now = new Date(), lang = getLang()) {
  let rest = text;
  const today = shift(now, 0);
  const take = (pattern) => {
    const match = pattern.exec(rest);
    if (match) rest = rest.slice(0, match.index) + ' ' + rest.slice(match.index + match[0].length);
    return match;
  };

  let { date, time } = (lang === 'en' ? english : french)(take, now, today);
  if (!date && time) {
    date = today;
    if (time[0] * 60 + time[1] <= now.getHours() * 60 + now.getMinutes()) date = shift(now, 1);
  }
  if (!date) return { due: '', title: text.trim() };
  const [h, min] = time ?? [9, 0];
  const title = rest.replace(/\s+/g, ' ').replace(/^[\s,.;-]+|[\s,.;-]+$/g, '');
  return { due: `${formatDate(date)} ${pad(h)}:${pad(min)}`, title };
}
