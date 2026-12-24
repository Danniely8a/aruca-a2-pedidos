/* Service Worker de Firebase Cloud Messaging (notificaciones push).
 * No usa Firebase SDK del CDN: recibe la configuración pública por la query
 * (?config=<base64 JSON>) al registrarse desde la app.
 * Muestra notificaciones en segundo plano y abre el enlace al pulsar. */
/* global importScripts, firebase, clients, self */

const params = new URLSearchParams(self.location.search);
const cfgB64 = params.get('config');
let firebaseConfig = null;
try {
  if (cfgB64) firebaseConfig = JSON.parse(atob(cfgB64));
} catch {
  firebaseConfig = null;
}

if (firebaseConfig) {
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');
  firebase.initializeApp(firebaseConfig);
  const messaging = firebase.messaging();

  // Mensajes en segundo plano.
  messaging.onBackgroundMessage((payload) => {
    const n = payload.notification || {};
    const d = payload.data || {};
    const title = n.title || prop('title', d) || 'A2 Pedidos';
    const body = n.body || prop('body', d) || '';
    const link = d.link || '/';
    const options = {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/favicon-32.png',
      tag: d.tag || d.dedupe_key || undefined,
      data: { link, event_type: d.event_type || '', reference_id: d.reference_id || '' }
    };
    self.registration.showNotification(title, options);
  });
}

function prop(k, d) {
  return k in d ? d[k] : '';
}

// Abrir el enlace de la notificación (pedido) al pulsarla.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = event.notification.data?.link || '/';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
      for (const c of lista) {
        if (new URL(c.url).origin === self.location.origin) {
          c.navigate(link);
          return c.focus();
        }
      }
      return clients.openWindow(link);
    })
  );
});
