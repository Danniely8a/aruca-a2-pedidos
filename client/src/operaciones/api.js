// API del módulo de almacén. La sesión va por cookie HttpOnly (authFetch);
// se mantienen los nombres exportados por compatibilidad con los componentes.
import { authFetch, AuthApiError, setAccessToken } from '../auth/client.js';

export const OPS_TOKEN_KEY = 'a2_ops_token';
export const OPS_USER_KEY = 'a2_ops_user';

export class OpsApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function opsApi(path, { method = 'GET', body, auth = true, signal } = {}) {
  try {
    return await authFetch(path, { method, body, auth, signal });
  } catch (e) {
    if (e instanceof AuthApiError) {
      if (e.status === 401 && auth) {
        setAccessToken(null);
        // Compatibilidad: limpiamos tokens antiguos de localStorage si existían.
        try {
          localStorage.removeItem(OPS_TOKEN_KEY);
          localStorage.removeItem(OPS_USER_KEY);
        } catch {}
        if (!window.location.pathname.startsWith('/operaciones/login')) {
          window.location.href = '/operaciones/login';
        }
      }
      throw new OpsApiError(e.message, e.status, e.code);
    }
    throw new OpsApiError('Error inesperado', 500);
  }
}

export const opsGet = (path, opts) => opsApi(path, opts);
export const opsPost = (path, body, opts) => opsApi(path, { ...opts, method: 'POST', body });
export const opsPatch = (path, body, opts) => opsApi(path, { ...opts, method: 'PATCH', body });
