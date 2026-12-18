// API del módulo de despacho. La sesión va por cookie HttpOnly (authFetch).
import { authFetch, AuthApiError, setAccessToken } from '../auth/client.js';

export const DESP_TOKEN_KEY = 'a2_desp_token';
export const DESP_USER_KEY = 'a2_desp_user';

export class DespApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function despApi(path, { method = 'GET', body, auth = true, signal } = {}) {
  try {
    return await authFetch(path, { method, body, auth, signal });
  } catch (e) {
    if (e instanceof AuthApiError) {
      if (e.status === 401 && auth) {
        setAccessToken(null);
        try {
          localStorage.removeItem(DESP_TOKEN_KEY);
          localStorage.removeItem(DESP_USER_KEY);
        } catch {}
        if (!window.location.pathname.startsWith('/despacho/login')) {
          window.location.href = '/despacho/login';
        }
      }
      throw new DespApiError(e.message, e.status, e.code);
    }
    throw new DespApiError('Error inesperado', 500);
  }
}

export const despPost = (path, body, opts) => despApi(path, { ...opts, method: 'POST', body });
export const despGet = (path, opts) => despApi(path, opts);
