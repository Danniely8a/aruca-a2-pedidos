import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api, setAccessToken } from '../api/client.js';
import { loginWebAuthn } from '../auth/client.js';

const AuthContext = createContext(null);

// Entorno de ventas (A2 Pedidos).
// La sesión se guarda en una cookie HttpOnly; al abrir la app se recupera con
// GET /api/auth/session (no hay tokens en localStorage).
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seguridad, setSeguridad] = useState({
    hasPasskey: false,
    lock_mode: 'off',
    persistent: false,
    last_unlock_at: null
  });
  // Tras un login por contraseña sin Passkey, se ofrece activar el acceso rápido
  // (el prompt se muestra en el Layout, ya dentro de la app).
  const [sugerirPasskey, setSugerirPasskey] = useState(false);

  useEffect(() => {
    let cancel = false;
    api('/api/auth/session', { auth: false })
      .then((data) => {
        if (cancel) return;
        if (data.authenticated && data.user && data.user.scope === 'ventas') {
          if (data.token) setAccessToken(data.token);
          setUser(data.user);
          setSeguridad({
            hasPasskey: data.hasPasskey === true,
            lock_mode: data.lock_mode || 'off',
            persistent: data.persistent === true,
            last_unlock_at: data.last_unlock_at || null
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
        const data = await api('/api/auth/login', {
          method: 'POST',
          body: { usuario, password, modulo: 'ventas', persistent },
          auth: false
        });
        setAccessToken(data.token);
        setUser(data.user);
        setSeguridad({
          hasPasskey: data.hasPasskey === true,
          lock_mode: data.lock_mode || 'off',
          persistent: data.persistent === true,
          last_unlock_at: null
        });
        setSugerirPasskey(data.hasPasskey !== true);
        return data.user;
      },
      async loginPasskey({ usuario, persistent = false } = {}) {
        const data = await loginWebAuthn({ usuario, modulo: 'ventas', persistent });
        setAccessToken(data.token);
        setUser(data.user);
        setSeguridad({
          hasPasskey: true,
          lock_mode: data.lock_mode || 'off',
          persistent: data.persistent === true,
          last_unlock_at: new Date().toISOString()
        });
        return data.user;
      },
      async logout() {
        try {
          await api('/api/auth/logout', { method: 'POST', auth: false });
        } catch {
          // aunque falle la red, limpiamos estado local
        }
        setAccessToken(null);
        setUser(null);
      }
    }),
    [user, loading, seguridad, sugerirPasskey]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
// Igual que useAuth pero devuelve null si no hay AuthProvider (almacén/despacho).
export const useAuthOptional = () => useContext(AuthContext);
