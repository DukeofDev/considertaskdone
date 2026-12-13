// Copie la page web (la même que le site) dans www/, que Capacitor emballe dans l'APK.
import { cpSync, mkdirSync, rmSync } from 'node:fs';

const from = new URL('../', import.meta.url);
const to = new URL('www/', import.meta.url);
rmSync(to, { recursive: true, force: true });
mkdirSync(to);
for (const name of ['index.html', 'manifest.webmanifest', 'icon.svg', 'css', 'js']) {
  cpSync(new URL(name, from), new URL(name, to), { recursive: true });
}
