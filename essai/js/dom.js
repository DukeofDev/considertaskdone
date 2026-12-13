// Création d'éléments sans innerHTML : le contenu d'une feuille partagée reste du texte.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false && c !== ''));
  return el;
}

export const option = (value, label = value || '—', selected = false) => h('option', { value, selected }, label);

export function select(name, values, current, extra = {}) {
  const all = current && !values.includes(current) ? [...values, current] : values;
  return h('select', { name, ...extra }, all.map((v) => option(v, v || '—', v === current)));
}

export const store = {
  get(key, fallback = null) {
    try { return JSON.parse(localStorage.getItem(`tpessai.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try {
      if (value == null) localStorage.removeItem(`tpessai.${key}`);
      else localStorage.setItem(`tpessai.${key}`, JSON.stringify(value));
    } catch { /* stockage indisponible : on continue en mémoire */ }
  },
};
