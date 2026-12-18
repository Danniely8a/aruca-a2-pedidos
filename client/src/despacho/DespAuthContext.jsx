import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { despApi } from './api.js';
import { api, setAccessToken } from '../api/client.js';
import { loginWebAuthn } from '../auth/client.js';

const DespAuthContext = createContext(null);

// Despacho (entregas). Comparte la capa de sesión (cookie HttpOnly) con ventas
// y almacén; solo permite usuarios con rol 'despacho' o 'jefe'.
export function DespAuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seguridad, setSeguridad] = useState({ hasPasskey: false, lock_mode: 'off', persistent: false });
  const [sugerirPasskey, setSugerirPasskey] = useState(false);

  const permitido = (u) => u && (u.rol === 'despacho' || u.rol === 'jefe');

  useEffect(() => {
    let cancel = false;
    api('/api/auth/session', { auth: false })
      .then((data) => {
        if (cancel) return;
        if (
          data.authenticated &&
          data.user &&
          data.user.scope === 'operaciones' &&
          data.modulos?.includes('despacho') &&
          permitido(data.user)
        ) {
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
        const data = await despApi('/api/operaciones/auth/login', {
          method: 'POST',
          body: { usuario, password, persistent, modulo: 'despacho' },
          auth: false
        });
        if (data.user?.rol !== 'despacho' && data.user?.rol !== 'jefe') {
          throw new Error('Este usuario no pertenece a Despacho');
        }
        setAccessToken(data.token);
        setUser(data.user);
        setSeguridad({ hasPasskey: data.hasPasskey === true, lock_mode: 'off', persistent });
        setSugerirPasskey(data.hasPasskey !== true);
        return data.user;
      },
      async loginPasskey({ usuario, persistent = false } = {}) {
        const data = await loginWebAuthn({ usuario, modulo: 'despacho', persistent });
        if (data.user?.rol !== 'despacho' && data.user?.rol !== 'jefe') {
          throw new Error('Este usuario no pertenece a Despacho');
        }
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

  return <DespAuthContext.Provider value={value}>{children}</DespAuthContext.Provider>;
}

export const useDespAuth = () => useContext(DespAuthContext);
