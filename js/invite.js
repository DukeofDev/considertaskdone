// Partage d'un tableau par courriel, et lien que la personne invitée ouvre.
// drive.file suffit : la feuille a été créée par l'appli ou choisie par la personne qui partage.
// La personne invitée doit ensuite la choisir une fois dans le sélecteur de Google : c'est ce geste
// qui donne à l'appli le droit de la lire avec son compte.
import { t } from './i18n.js';

export const validEmail = (s) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(s).trim());

const ID = /^[A-Za-z0-9_-]{20,200}$/;
export const inviteLink = (site, sheetId) => `${site}?invite=${sheetId}`;
export function inviteFrom(search) {
  const id = new URLSearchParams(search).get('invite');
  return id && ID.test(id) ? id : null;
}

export async function shareSheet(fetchFn, token, sheetId, { email, message }) {
  const params = new URLSearchParams({ sendNotificationEmail: 'true', ...(message && { emailMessage: message }) });
  const response = await fetchFn(`https://www.googleapis.com/drive/v3/files/${sheetId}/permissions?${params}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'user', role: 'writer', emailAddress: email.trim() }),
  });
  if (!response.ok) {
    const json = await response.json().catch(() => ({}));
    throw Object.assign(new Error(t('Google n\'a pas partagé la feuille : {reason}', { reason: json.error?.message ?? response.status })), { status: response.status });
  }
}
