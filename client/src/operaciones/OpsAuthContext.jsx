import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { opsApi } from './api.js';
import { api, setAccessToken } from '../api/client.js';
import { loginWebAuthn } from '../auth/client.js';

const OpsAuthContext = createContext(null);

// Almacén (operaciones). Comparte la capa de sesión (cookie HttpOnly) con ventas.
export function OpsAuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seguridad, setSeguridad] = useState({ hasPasskey: false, lock_mode: 'off', persistent: false });
  const [sugerirPasskey, setSugerirPasskey] = useState(false);

  useEffect(() => {
    let cancel = false;
    api('/api/auth/session', { auth: false })
      .then((data) => {
        if (cancel) return;
        if (data.authenticated && data.user && data.user.scope === 'operaciones' && data.modulos?.includes('operaciones')) {
          if (data.token) setAccessToken(data.token);
          setUser(data.user);
          setSeguridad({
            hasPasskey: data.hasPasskey === true,
            lock_mode: data.lock_mode || 'off',
            persistent: data.persistent === true
          });
        } else {
          setUser(null);
        }
      })
      .catch(() => {
        if (!cancel) setUser(null);
      })
      .finally(() => {
        if (!cancel) setLoading(false);
      });
    return () => {
      cancel = true;
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      seguridad,
      setSeguridad,
      sugerirPasskey,
      descartarSugerenciaPasskey: () => setSugerirPasskey(false),
      async login(usuario, password, persistent = false) {
        const data = await opsApi('/api/operaciones/auth/login', {
          method: 'POST',
          body: { usuario, password, persistent, modulo: 'operaciones' },
          auth: false
        });
        setAccessToken(data.token);
        setUser(data.user);
        setSeguridad({ hasPasskey: data.hasPasskey === true, lock_mode: 'off', persistent });
        setSugerirPasskey(data.hasPasskey !== true);
        return data.user;
      },
      async loginPasskey({ usuario, persistent = false } = {}) {
        const data = await loginWebAuthn({ usuario, modulo: 'operaciones', persistent });
        setAccessToken(data.token);
        setUser(data.user);
        setSeguridad({ hasPasskey: true, lock_mode: 'off', persistent });
        return data.user;
      },
      async logout() {
        try {
          await api('/api/auth/logout', { method: 'POST', auth: false });
        } catch {
          // limpieza local igualmente
        }
        setAccessToken(null);
        setUser(null);
      }
    }),
    [user, loading, seguridad, sugerirPasskey]
  );

  return <OpsAuthContext.Provider value={value}>{children}</OpsAuthContext.Provider>;
}

export const useOpsAuth = () => useContext(OpsAuthContext);
