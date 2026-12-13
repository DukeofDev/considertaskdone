// Ajout et modification. La dictée ne crée jamais rien : la personne confirme.
import { h, select, option } from './dom.js';
import { UNASSIGNED } from './schema.js';

const Recognition = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;
const split = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function taskForm({ task, choices, editing, analyze, onMembers, onSubmit, onClose }) {
  const input = (name, props = {}) => h('input', { name, value: task[name] ?? '', ...props });
  const pick = (name, optional = false) => select(name, optional ? ['', ...choices[name]] : choices[name], task[name]);
  const field = (label, control) => h('label', {}, h('span', {}, label), control);

  const title = input('Tâche', { required: true, placeholder: 'Ex. : appeler le garage demain à 10 h', autocomplete: 'off' });
  const date = h('input', { type: 'date', name: 'date' });
  const time = h('input', { type: 'time', name: 'time' });
  const reminders = h('div', { className: 'checks' });
  const understood = h('div', { className: 'chips', 'aria-live': 'polite' });
  const status = h('p', { className: 'hint', 'aria-live': 'polite' });
  const participants = h('div', { className: 'checks' });
  const others = h('input', { name: 'Participants', placeholder: 'Séparés par des virgules' });
  const members = () => choices['Assigné à'].filter((n) => n !== UNASSIGNED);

  // Les membres sont des cases ; les autres noms restent en texte libre.
  function setParticipants(value) {
    const chosen = split(value);
    participants.replaceChildren(...members().map((v) => h('label', { className: 'inline' },
      h('input', { type: 'checkbox', name: 'participant', value: v, checked: chosen.includes(v) }), v)));
    others.value = chosen.filter((v) => !members().includes(v)).join(', ');
  }
  const chosenParticipants = () => [...participants.querySelectorAll('input:checked')].map((el) => el.value).concat(split(others.value));

  function setReminders(value) {
    const chosen = split(value);
    const all = [...new Set([...choices['Fréquence du rappel'], ...chosen])];
    reminders.replaceChildren(...all.map((v) => h('label', { className: 'inline' },
      h('input', { type: 'checkbox', name: 'reminder', value: v, checked: chosen.includes(v) }), v)));
  }
  function setDue(value) {
    const m = /^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))?/.exec(value);
    date.value = m?.[1] ?? '';
    time.value = m?.[2] ?? '';
  }

  const run = async () => {
    const text = title.value.trim();
    if (!text) return;
    status.textContent = 'Analyse en cours…';
    const { fields, warning, source } = await analyze(text);
    for (const [name, value] of Object.entries(fields)) {
      if (name === 'Échéance') setDue(value);
      else if (name === 'Fréquence du rappel') setReminders(value);
      else if (name === 'Participants') setParticipants(value);
      else if (form.elements[name]) {
        const el = form.elements[name];
        if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === value)) el.append(option(value));
        el.value = value;
      }
    }
    understood.replaceChildren(h('strong', {}, 'Voici ce que j\'ai compris'),
      ...Object.entries(fields).map(([k, v]) => h('span', { className: 'chip' }, `${k} : ${v}`)));
    status.textContent = [source === 'gemini' ? '' : warning, 'Vérifie, corrige au besoin, puis touche Ajouter.'].filter(Boolean).join(' ');
  };

  let mic = null;
  if (Recognition) {
    // Micro refusé : celui du clavier ne demande aucune permission au site.
    const useKeyboard = () => {
      status.textContent = `Touche le champ « Tâche », puis le micro de ton clavier.${editing ? '' : ' Ensuite, « Analyser le message ».'}`;
      title.focus();
    };
    // Demander le micro directement fait apparaître la fenêtre du navigateur quand la dictée seule ne le fait pas.
    const askMic = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        return true;
      } catch { return false; }
    };
    const dictate = (mayAsk) => {
      const rec = new Recognition();
      rec.lang = 'fr-CA';
      mic.classList.add('listening');
      status.textContent = 'Parle maintenant…';
      rec.onresult = (e) => { title.value = [...e.results].map((r) => r[0].transcript).join(' ').trim(); run(); };
      rec.onerror = async (e) => {
        if (!['not-allowed', 'service-not-allowed'].includes(e.error)) status.textContent = 'Je n\'ai rien entendu. Réessaie.';
        else if (mayAsk && await askMic()) dictate(false);
        else useKeyboard();
      };
      rec.onend = () => mic.classList.remove('listening');
      rec.start();
    };
    mic = h('button', { type: 'button', className: 'mic', 'aria-label': 'Dicter', onclick: () => dictate(true) }, '🎤');
  }

  const read = () => {
    const data = new FormData(form);
    const out = {};
    for (const [name, value] of data) if (!['date', 'time', 'reminder', 'participant', 'Participants'].includes(name)) out[name] = String(value).trim();
    out['Échéance'] = date.value ? `${date.value} ${time.value || '09:00'}` : '';
    out['Fréquence du rappel'] = data.getAll('reminder').join(', ');
    out['Participants'] = chosenParticipants().join(', ');
    return out;
  };

  const assignees = () => (form.elements['Type']?.value === 'Rendez-vous' ? choices['Assigné à'].filter((v) => v !== UNASSIGNED) : choices['Assigné à']);

  const form = h('form', { onsubmit: (e) => { e.preventDefault(); onSubmit(read(), initial); } },
    h('h2', {}, editing ? `Modifier ${task['ID']}` : 'Nouvelle tâche'),
    h('div', { className: 'titlerow' }, field('Tâche', title), mic),
    !editing && h('button', { type: 'button', className: 'ghost analyze', onclick: run }, 'Analyser le message'),
    understood, status,
    h('div', { className: 'grid' },
      field('Date', date), field('Heure', time),
      h('div', {}, field('Assigné à', pick('Assigné à')),
        h('button', { type: 'button', className: 'link small', onclick: onMembers }, '👥 Membres')),
      field('Priorité', pick('Priorité', true)),
      field('Type', pick('Type')), field('Catégorie', pick('Catégorie', true)),
      editing && field('Statut', pick('Statut'))),
    h('details', { open: editing },
      h('summary', {}, 'Plus de détails'),
      field('Lieu', input('Lieu', { list: 'lieux' })),
      h('datalist', { id: 'lieux' }, choices['Lieu'].map((v) => option(v))),
      field('Durée estimée (min)', input('Durée estimée (min)', { type: 'number', min: 0, inputMode: 'numeric' })),
      h('div', { className: 'grid' },
        field('Récurrente ?', pick('Récurrente ?')), field('Fréquence', pick('Fréquence', true)),
        field('Fin de récurrence', input('Fin de récurrence', { type: 'date' })), field('Rappel ?', pick('Rappel ?'))),
      h('fieldset', {}, h('legend', {}, 'Fréquence du rappel'), reminders),
      h('fieldset', {}, h('legend', {}, 'Participants'), participants, field('Autres participants', others)),
      field('Description', h('textarea', { name: 'Description', rows: 3, value: task['Description'] ?? '' })),
      field('Lien', input('Lien', { type: 'url', placeholder: 'https://…' }))),
    h('div', { className: 'actions' },
      h('button', { type: 'button', className: 'ghost', onclick: onClose }, 'Fermer'),
      h('button', { type: 'submit', className: 'primary' }, editing ? 'Enregistrer' : 'Ajouter')));

  setDue(task['Échéance'] ?? '');
  setReminders(task['Fréquence du rappel'] ?? '');
  setParticipants(task['Participants'] ?? '');
  function fillAssignees(value) {
    const allowed = assignees();
    const keep = allowed.includes(value) ? value : allowed[0];
    form.elements['Assigné à'].replaceChildren(...allowed.map((v) => option(v, v, v === keep)));
  }
  form.elements['Type'].addEventListener('change', () => fillAssignees(form.elements['Assigné à'].value));
  // La liste des membres a changé pendant que le formulaire est ouvert.
  form.setPeople = (next, renamed = {}) => {
    const assigned = form.elements['Assigné à'].value;
    const chosen = chosenParticipants().map((v) => renamed[v] ?? v);
    choices = { ...choices, 'Assigné à': next };
    fillAssignees(renamed[assigned] ?? assigned);
    setParticipants(chosen.join(', '));
  };
  const initial = read();
  return form;
}
