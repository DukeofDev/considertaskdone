// L'essai a déménagé dans /trial/ : l'ancien service worker se retire.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.registration.unregister()));
