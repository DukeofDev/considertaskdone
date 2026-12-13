const { LocalNotifications, GoogleAuth, Diagnostic } = window.Capacitor.Plugins;
const log = (text) => { document.getElementById('log').textContent += `${new Date().toLocaleTimeString('fr-CA')} — ${text}\n`; };

async function diagnostic() {
  log(`Son : ${JSON.stringify(await Diagnostic.son(), null, 1)}`);
}

async function alarm(minutes) {
  const { display } = await LocalNotifications.requestPermissions();
  if (display !== 'granted') return log('Notifications refusées.');
  let { exact_alarm: exact } = await LocalNotifications.checkExactNotificationSetting();
  if (exact !== 'granted') ({ exact_alarm: exact } = await LocalNotifications.changeExactNotificationSetting());
  const at = new Date(Date.now() + minutes * 60000);
  // Identifiant neuf à chaque fois : le module ne resonne pas pour une notification encore affichée.
  await LocalNotifications.schedule({
    notifications: [{ id: Date.now() % 1000000000, channelId: 'envolee', title: 'Essai Tâches', body: `Prévue à ${at.toLocaleTimeString('fr-CA')}`, schedule: { at: at.toISOString(), allowWhileIdle: true } }],
  });
  log(`Rappel programmé pour ${at.toLocaleTimeString('fr-CA')} (exacte : ${exact}).`);
  await diagnostic();
}

// Le jeton n'est jamais affiché ni gardé : il sert seulement à prouver que l'accès fonctionne.
async function google() {
  const { token } = await GoogleAuth.signIn();
  const headers = { Authorization: `Bearer ${token}` };
  const me = await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers })).json();
  const files = await fetch('https://www.googleapis.com/drive/v3/files?pageSize=10&fields=files(id)', { headers });
  log(`Connecté : ${me.email}. Drive : HTTP ${files.status}.`);
}

const run = (fn) => fn().catch((e) => log(`Erreur : ${e.message}`));
for (const b of document.querySelectorAll('[data-minutes]')) b.onclick = () => run(() => alarm(Number(b.dataset.minutes)));
document.getElementById('google').onclick = () => run(google);
document.getElementById('diagnostic').onclick = () => run(diagnostic);
document.getElementById('reglages').onclick = () => run(() => Diagnostic.reglages());
