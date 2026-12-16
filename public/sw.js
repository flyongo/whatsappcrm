// WhatsApp CRM Service Worker — enables 1-click desktop/mobile PWA install,
// reliable Android/Desktop/iOS notifications, and tap-to-open conversation routing.

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Pass-through fetch handler (required for Chrome/Edge PWA installability)
// without intercepting or caching authenticated API responses.
self.addEventListener('fetch', () => {});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || '/inbox';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            client.focus();
            if ('navigate' in client) {
              return client.navigate(targetUrl);
            }
            return client;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'New WhatsApp Message', body: event.data.text() };
  }
  const title = payload.title || 'New WhatsApp Message';
  const isCall = Boolean(payload.isCall || payload.kind === 'call');
  const soundEnabled = payload.sound !== false;
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, {
        body: payload.body || '',
        icon: payload.icon || '/icons/icon-any-192.png',
        badge: '/icons/icon-any-192.png',
        tag: payload.tag || (isCall ? 'wa-incoming-call' : 'wa-message'),
        renotify: true,
        silent: !soundEnabled,
        requireInteraction: isCall,
        vibrate: isCall ? [400, 150, 400, 150, 400] : [200, 100, 200],
        data: { url: payload.url || '/inbox' },
      }),
      soundEnabled
        ? self.clients
            .matchAll({ type: 'window', includeUncontrolled: true })
            .then((clients) => {
              for (const client of clients) {
                client.postMessage({
                  type: 'WACRM_PUSH_ALERT',
                  isCall,
                });
              }
            })
        : Promise.resolve(),
    ]),
  );
});
