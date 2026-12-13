// Fond neutre pour tous les thèmes ; la couleur ne sert qu'en accent.
export const NEUTRAL = {
  light: { bg: '#f4f4f5', card: '#ffffff', text: '#18181b', muted: '#52525b', danger: '#b91c1c', line: '#e4e4e7' },
  dark: { bg: '#18181b', card: '#242427', text: '#f4f4f5', muted: '#b4b4bd', danger: '#ff8a80', line: '#3f3f46' },
};
const theme = (id, name, light, dark) => ({ id, name, light: { accent: light, onAccent: '#ffffff' }, dark: { accent: dark, onAccent: '#101012' } });
export const THEMES = [
  theme('menthe', 'Graphite menthe', '#04724d', '#3ee6a8'),
  theme('famille', 'Chaud famille', '#a84300', '#ffa94d'),
  theme('foret', 'Forêt douce', '#3f6212', '#a3e635'),
  theme('mer', 'Bord de mer', '#0b6aa8', '#4cc9ff'),
  theme('lavande', 'Lavande', '#6d28d9', '#c4a1ff'),
  theme('framboise', 'Framboise', '#be185d', '#ff7eb6'),
];

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
