const BASE = import.meta.env.VITE_API_URL || '';
export const DESP_TOKEN_KEY = 'a2_desp_token';
export const DESP_USER_KEY = 'a2_desp_user';

export class DespApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function despApi(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem(DESP_TOKEN_KEY);
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    });
  } catch (e) {
    if (e?.name === 'AbortError') {
      throw new DespApiError('El servidor tardó demasiado. Intenta de nuevo.', 0);
    }
    throw new DespApiError('No hay conexión con el servidor', 0);
  } finally {
    clearTimeout(timer);
  }

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (!res.ok) {
    if (res.status === 401 && auth) {
      localStorage.removeItem(DESP_TOKEN_KEY);
      localStorage.removeItem(DESP_USER_KEY);
      if (!window.location.pathname.startsWith('/despacho/login')) {
        window.location.href = '/despacho/login';
      }
    }
    throw new DespApiError(data.error || `Error ${res.status}`, res.status);
  }
  return data;
}

export const despPost = (path, body, opts) =>
  despApi(path, { ...opts, method: 'POST', body });
