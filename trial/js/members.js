// Liste des membres d'un tableau (logique pure). Elle est gardée dans l'onglet « Schéma » de la feuille.
import { UNASSIGNED, fold } from './schema.js';

// { to } ajoute, { from, to } renomme, { from } supprime.
export function changeMembers(names, { from = null, to = null }) {
  if (from != null && !names.includes(from)) throw new Error(`Membre introuvable : ${from}`);
  if (to == null) return names.filter((n) => n !== from);
  const name = to.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Écris un nom.');
  if (name.includes(',')) throw new Error('Un nom ne peut pas contenir de virgule.');
  if (name.length > 40) throw new Error('Ce nom est trop long (40 caractères au plus).');
  if (fold(name) === fold(UNASSIGNED)) throw new Error('Ce nom est réservé.');
  if (names.some((n) => n !== from && fold(n) === fold(name))) throw new Error(`« ${name} » est déjà dans la liste.`);
  return from == null ? [...names, name] : names.map((n) => (n === from ? name : n));
}
