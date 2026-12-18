// Capa común de autenticación del cliente (ventas, almacén y despacho).
// La sesión vive en una cookie HttpOnly; aquí solo se conserva, en memoria,
// el JWT corto (15 min) devuelto por el servidor. Nunca en localStorage.
import {
  startRegistration,
  startAuthentication,
  browserSupportsWebAuthn
} from '@simplewebauthn/browser';

const BASE = import.meta.env.VITE_API_URL || '';

let accessToken = null;
let onUnauthorized = null;

export const setAccessToken = (t) => {
  accessToken = t || null;
};
export const getAccessToken = () => accessToken;
export const setOnUnauthorized = (fn) => {
  onUnauthorized = fn;
};

export class AuthApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function authFetch(path, { method = 'GET', body, auth = true, signal } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const controller = signal ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: 'include', // envía/recibe la cookie HttpOnly de sesión
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: signal || controller?.signal
    });
  } catch (e) {
    if (timer) clearTimeout(timer);
    if (e?.name === 'AbortError') {
      throw new AuthApiError('El servidor tardó demasiado. Intenta de nuevo.', 0);
    }
    throw new AuthApiError('No hay conexión con el servidor', 0);
  } finally {
    if (timer) clearTimeout(timer);
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (!res.ok) {
    if (res.status === 401 && auth) {
      accessToken = null;
      if (onUnauthorized) onUnauthorized();
    }
    throw new AuthApiError(data.error || `Error ${res.status}`, res.status, data.code);
  }
  return data;
}

// ---------------------------------------------------------------------------
// WebAuthn (Passkeys) usando los mecanismos de seguridad del dispositivo.
// No se accede a biometría: el sistema operativo decide (huella, Face ID,
// PIN, patrón, Windows Hello o gestor de passkeys).
// ---------------------------------------------------------------------------
export const webAuthnDisponible = () => {
  try {
    return Boolean(browserSupportsWebAuthn() && window.isSecureContext);
  } catch {
    return false;
  }
};

// Error de cancelación del usuario → no mostrar como error rojo.
export const esCancelacionWebAuthn = (e) =>
  e?.name === 'NotAllowedError' ||
  e?.name === 'AbortError' ||
  /not allowed|cancel|abort/i.test(String(e?.message || ''));

export async function registroWebAuthn(deviceName) {
  const options = await authFetch('/api/auth/passkeys/register/options', {
    method: 'POST',
    body: { device_name: deviceName }
  });
  let attestation;
  try {
    attestation = await startRegistration({ optionsJSON: options });
  } catch (e) {
    if (esCancelacionWebAuthn(e)) throw new AuthApiError('Cancelaste la activación', 0, 'CANCELLED');
    throw new AuthApiError('Tu dispositivo no pudo crear la Passkey', 0);
  }
  return authFetch('/api/auth/passkeys/register/verify', {
    method: 'POST',
    body: { response: attestation, device_name: deviceName }
  });
}

export async function loginWebAuthn({ usuario, modulo = 'ventas', persistent = false } = {}) {
  const options = await authFetch('/api/auth/passkeys/login/options', {
    method: 'POST',
    body: { usuario, modulo },
    auth: false
  });
  let assertion;
  try {
    assertion = await startAuthentication({ optionsJSON: options });
  } catch (e) {
    if (esCancelacionWebAuthn(e)) throw new AuthApiError('Cancelaste el acceso rápido', 0, 'CANCELLED');
    throw new AuthApiError('No se pudo usar la Passkey en este dispositivo', 0);
  }
  return authFetch('/api/auth/passkeys/login/verify', {
    method: 'POST',
    body: { response: assertion, modulo, persistent },
    auth: false
  });
}

// Desbloqueo / reautenticación con Passkey de la sesión actual.
export async function stepUpWebAuthn() {
  const options = await authFetch('/api/auth/passkeys/stepup/options', { method: 'POST' });
  let assertion;
  try {
    assertion = await startAuthentication({ optionsJSON: options });
  } catch (e) {
    if (esCancelacionWebAuthn(e)) throw new AuthApiError('Cancelaste la verificación', 0, 'CANCELLED');
    throw new AuthApiError('No se pudo usar la Passkey en este dispositivo', 0);
  }
  return authFetch('/api/auth/passkeys/stepup/verify', {
    method: 'POST',
    body: { response: assertion }
  });
}
