// Notificaciones push (Firebase Cloud Messaging) en el navegador / PWA.
// La configuración pública de Firebase se inyecta en build con variables
// VITE_FIREBASE_* (ver docs/PUSH_NOTIFICATIONS.md). Sin ellas, la app sigue
// funcionando y la campana muestra las notificaciones aunque no haya push.
import { api } from '../api/client.js';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || ''
};

export const firebaseConfigurado = () =>
  Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.messagingSenderId && firebaseConfig.appId);
export const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY || '';

export const pushSoportado = () => {
  try {
    return (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'Notification' in window &&
      'PushManager' in window &&
      window.isSecureContext
    );
  } catch {
    return false;
  }
};

export const permisoNotificaciones = () => {
  try {
    return typeof Notification !== 'undefined' ? Notification.permission : 'default';
  } catch {
    return 'default';
  }
};

let messagingPromise = null;

async function getMessaging() {
  if (!firebaseConfigurado()) return null;
  if (!messagingPromise) {
    messagingPromise = (async () => {
      const { initializeApp, getApps } = await import('firebase/app');
      const { getMessaging, isSupported } = await import('firebase/messaging');
      if (!(await isSupported())) return null;
      const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
      return getMessaging(app);
    })().catch((e) => {
      console.warn('[push] Firebase Messaging no disponible:', e.message);
      return null;
    });
  }
  return messagingPromise;
}

const swUrl = () => {
  const params = new URLSearchParams({ config: btoa(JSON.stringify(firebaseConfig)) });
  return `/firebase-messaging-sw.js?${params.toString()}`;
};

// Registra el Service Worker de Firebase Messaging (scope raíz).
async function registrarSw() {
  const reg = await navigator.serviceWorker.register(swUrl(), { scope: '/' });
  return reg;
}

// Pide permiso y registra el token FCM en el backend. Debe llamarse solo
// tras una acción voluntaria del usuario (botón "Activar notificaciones").
export async function activarPush() {
  if (!pushSoportado()) {
    throw new Error('Este dispositivo o navegador no admite notificaciones push');
  }
  if (!firebaseConfigurado()) {
    throw new Error(
      'Las notificaciones push no están configuradas en el servidor (falta Firebase). La campana seguirá funcionando.'
    );
  }
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') {
    throw new Error('Permiso de notificaciones denegado');
  }
  const messaging = await getMessaging();
  if (!messaging) throw new Error('Firebase Messaging no está disponible en este navegador');

  await registrarSw();
  const { getToken } = await import('firebase/messaging');
  const token = await getToken(messaging, {
    vapidKey,
    serviceWorkerRegistration: await navigator.serviceWorker.ready
  });
  if (!token) throw new Error('No se pudo obtener el token de notificaciones');

  const plataforma = /android/i.test(navigator.userAgent)
    ? 'android'
    : /iphone|ipad|ipod/i.test(navigator.userAgent)
      ? 'ios'
      : /mac/i.test(navigator.userAgent)
        ? 'macos'
        : /windows/i.test(navigator.userAgent)
          ? 'windows'
          : 'linux';
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

  await api('/api/notifications/devices', {
    method: 'POST',
    body: { registration_id: token, device_type: standalone ? 'pwa' : 'web', platform: plataforma }
  });
  return token;
}

// Se llama al iniciar la app (si el usuario ya dio permiso y está habilitado):
// re-registra el token y escucha mensajes en primer plano (campana).
export async function sincronizarPush({ onForeground } = {}) {
  if (!pushSoportado() || !firebaseConfigurado()) return false;
  if (permisoNotificaciones() !== 'granted') return false;
  try {
    const messaging = await getMessaging();
    if (!messaging) return false;
    await registrarSw();
    const { getToken, onMessage } = await import('firebase/messaging');
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: await navigator.serviceWorker.ready
    });
    if (token) {
      const standalone =
        window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
      await api('/api/notifications/devices', {
        method: 'POST',
        body: {
          registration_id: token,
          device_type: standalone ? 'pwa' : 'web',
          platform: /android/i.test(navigator.userAgent) ? 'android' : /iphone|ipad/i.test(navigator.userAgent) ? 'ios' : 'desktop'
        }
      }).catch(() => {});
    }
    if (onForeground) {
      onMessage(messaging, (payload) => {
        onForeground(payload);
      });
    }
    return true;
  } catch (e) {
    console.warn('[push] sincronizar:', e.message);
    return false;
  }
}

export async function desactivarPush() {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        if ((reg.active?.scriptURL || '').includes('firebase-messaging-sw.js')) {
          await reg.unregister();
        }
      }
    }
  } catch {}
  await api('/api/notifications/push/prefs', { method: 'PUT', body: { enabled: false } }).catch(() => {});
}

export async function enviarPruebaPush() {
  return api('/api/notifications/push/test', { method: 'POST' });
}
