import {
  AuthApiError,
  authFetch,
  getAccessToken,
  setAccessToken,
  setOnUnauthorized
} from '../auth/client.js';

const BASE = import.meta.env.VITE_API_URL || '';

export class ApiClientError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// La sesión vive en una cookie HttpOnly (`aruca_sid`). El JWT corto (15 min)
// solo se guarda en memoria; si se pierde al recargar, /api/auth/session lo
// recupera a partir de la cookie.
export { setAccessToken, getAccessToken, setOnUnauthorized };

export async function api(path, { method = 'GET', body, auth = true, signal } = {}) {
  try {
    return await authFetch(path, { method, body, auth, signal });
  } catch (e) {
    if (e instanceof AuthApiError) {
      if (e.status === 401 && auth) {
        setAccessToken(null);
        if (
          !window.location.pathname.startsWith('/login') &&
          !window.location.pathname.startsWith('/operaciones/login') &&
          !window.location.pathname.startsWith('/despacho/login')
        ) {
          const destino = window.location.pathname.startsWith('/operaciones')
            ? '/operaciones/login'
            : window.location.pathname.startsWith('/despacho')
              ? '/despacho/login'
              : '/login';
          window.location.href = destino;
        }
      }
      throw new ApiClientError(e.message, e.status, e.code);
    }
    throw new ApiClientError('Error inesperado', 500);
  }
}

export const get = (path, opts) => api(path, opts);
export const post = (path, body, opts) => api(path, { ...opts, method: 'POST', body });
export const patch = (path, body, opts) => api(path, { ...opts, method: 'PATCH', body });
export const del = (path, opts) => api(path, { ...opts, method: 'DELETE' });
