// Service Worker: zeigt Push-Benachrichtigungen an und öffnet beim Antippen die richtige Seite.
// Er speichert bewusst nichts zwischen: der Einsatzplan ist immer aktuell aus dem Netz.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { body: event.data && event.data.text() }; }
  const title = d.title || 'Mahlzeitendienst Binningen';
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: 'img/icon-192.png',
    badge: 'img/badge-96.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || './' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        c.navigate ? await c.navigate(url) : c.postMessage({ open: url });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
