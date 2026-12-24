import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Firebase Admin SDK (FCM) — solo distribución de notificaciones push.
// Es opcional: si no hay credenciales configuradas, la app funciona igual y
// las notificaciones quedan en la campana sin envío push.
// ---------------------------------------------------------------------------

let messaging = null;
let inicializado = false;

function parseCredenciales() {
  // 1) JSON completo en variable de entorno: FIREBASE_SERVICE_ACCOUNT (o FCM_SERVICE_ACCOUNT_JSON)
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FCM_SERVICE_ACCOUNT_JSON;
  if (raw) {
    try {
      const obj = JSON.parse(raw);
      if (obj.private_key) obj.private_key = obj.private_key.replace(/\\n/g, '\n');
      return obj;
    } catch {
      console.warn('[push] FIREBASE_SERVICE_ACCOUNT no es un JSON válido');
    }
  }
  // 2) Ruta a archivo JSON: FIREBASE_SERVICE_ACCOUNT_FILE
  const file = process.env.FIREBASE_SERVICE_ACCOUNT_FILE;
  if (file) {
    try {
      const p = path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
      const obj = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (obj.private_key) obj.private_key = obj.private_key.replace(/\\n/g, '\n');
      return obj;
    } catch (e) {
      console.warn('[push] No se pudo leer FIREBASE_SERVICE_ACCOUNT_FILE:', e.message);
    }
  }
  // 3) Credenciales por partes
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (clientEmail && privateKey && projectId) {
    return {
      type: 'service_account',
      project_id: projectId,
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, '\n')
    };
  }
  return null;
}

export async function initFcm() {
  if (inicializado) return messaging;
  inicializado = true;
  const creds = parseCredenciales();
  if (!creds) {
    console.log('[push] Firebase no configurado: las notificaciones solo irán a la campana.');
    return null;
  }
  try {
    const mod = await import('firebase-admin/app');
    const msg = await import('firebase-admin/messaging');
    if (!mod.getApps().length) {
      mod.initializeApp({ credential: mod.cert(creds) });
    }
    messaging = msg.getMessaging();
    console.log('[push] Firebase Admin inicializado (proyecto', creds.project_id || '?', ')');
  } catch (e) {
    console.warn('[push] No se pudo inicializar Firebase Admin:', e.message);
    messaging = null;
  }
  return messaging;
}

export const pushDisponible = () => Boolean(messaging);

// Envía un mensaje FCM a una lista de tokens. Devuelve qué tokens fallaron.
export async function enviarPush(tokens, payload) {
  if (!messaging || !tokens.length) return { sent: 0, invalid: [], error: null };
  const invalid = [];
  let sent = 0;
  try {
    // sendEach en lotes de 500 (límite FCM).
    for (let i = 0; i < tokens.length; i += 500) {
      const lote = tokens.slice(i, i + 500);
      const resp = await messaging.sendEachForMulticast({
        tokens: lote,
        notification: { title: payload.title, body: payload.message },
        data: {
          event_type: String(payload.event_type || ''),
          reference_id: String(payload.reference_id || ''),
          reference_type: String(payload.reference_type || ''),
          link: String(payload.link || '/'),
          notification_id: String(payload.notification_id || '')
        },
        webpush: {
          notification: {
            icon: '/icons/icon-192.png',
            badge: '/icons/favicon-32.png',
            tag: payload.dedupe_key || undefined,
            data: { link: payload.link || '/', reference_id: String(payload.reference_id || '') }
          },
          fcmOptions: { link: payload.pushLink || undefined }
        }
      });
      sent += resp.successCount || 0;
      resp.responses.forEach((r, idx) => {
        if (r.success) return;
        const code = r.error?.code || '';
        if (
          code.includes('registration-token-not-registered') ||
          code.includes('invalid-argument') ||
          code.includes('invalid-registration-token')
        ) {
          invalid.push(lote[idx]);
        }
      });
    }
    return { sent, invalid, error: null };
  } catch (e) {
    console.warn('[push] Error enviando a FCM:', e.message);
    return { sent, invalid, error: e.message };
  }
}

export const configFcm = { config };
