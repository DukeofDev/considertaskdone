// Connexion Google et sélecteur de fichiers. Permission demandée : drive.file,
// c'est-à-dire uniquement les feuilles créées par l'outil ou choisies par la personne.
const FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = `openid email profile ${FILE_SCOPE}`;
// Demandées seulement quand la personne active les rappels par l'agenda.
const CALENDAR_SCOPES = ['https://www.googleapis.com/auth/calendar.app.created', 'https://www.googleapis.com/auth/calendar.calendarlist.readonly'];
const loaded = new Map();

function script(src) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = resolve;
      el.onerror = () => { loaded.delete(src); reject(new Error('Impossible de joindre Google. Vérifie ta connexion.')); };
      document.head.append(el);
    }));
  }
  return loaded.get(src);
}

// À appeler avant le clic, sinon le navigateur bloque la fenêtre de connexion.
export const preload = () => script('https://accounts.google.com/gsi/client');

export async function signIn(clientId, { calendar = false } = {}) {
  await preload();
  const response = await new Promise((resolve, reject) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: calendar ? [SCOPES, ...CALENDAR_SCOPES].join(' ') : SCOPES,
      callback: (r) => (r.error ? reject(new Error(r.error_description ?? r.error)) : resolve(r)),
      error_callback: () => reject(new Error('Connexion annulée ou fenêtre bloquée.')),
    });
    client.requestAccessToken();
  });
  if (!google.accounts.oauth2.hasGrantedAllScopes(response, FILE_SCOPE)) {
    throw new Error('Il faut cocher l\'accès aux fichiers Google Drive dans la fenêtre de connexion.');
  }
  const info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${response.access_token}` } });
  if (!info.ok) throw new Error('Google n\'a pas confirmé ton identité.');
  const { email, given_name: name = '' } = await info.json();
  return {
    token: response.access_token, expires: Date.now() + (response.expires_in - 60) * 1000, email, name,
    calendar: google.accounts.oauth2.hasGrantedAllScopes(response, ...CALENDAR_SCOPES),
  };
}

export async function pickSheet({ apiKey, appId }, token) {
  await script('https://apis.google.com/js/api.js');
  await new Promise((resolve) => gapi.load('picker', resolve));
  return new Promise((resolve) => {
    const view = (owned, label) => new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setOwnedByMe(owned).setLabel(label);
    new google.picker.PickerBuilder()
      .setDeveloperKey(apiKey)
      .setAppId(appId)
      .setOAuthToken(token)
      .setLocale('fr')
      .addView(view(true, 'Mes feuilles'))
      .addView(view(false, 'Partagées avec moi'))
      .setCallback((data) => {
        if (data.action === google.picker.Action.PICKED) resolve({ id: data.docs[0].id, title: data.docs[0].name });
        if (data.action === google.picker.Action.CANCEL) resolve(null);
      })
      .build()
      .setVisible(true);
  });
}
