import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { despApi, DESP_TOKEN_KEY, DESP_USER_KEY } from './api.js';

const DespAuthContext = createContext(null);

export function DespAuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(DESP_USER_KEY)) || null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(Boolean(localStorage.getItem(DESP_TOKEN_KEY)));

  useEffect(() => {
    const token = localStorage.getItem(DESP_TOKEN_KEY);
    if (!token) {
      setLoading(false);
      return;
    }
    despApi('/api/operaciones/auth/me')
      .then((data) => {
        setUser(data.user);
        localStorage.setItem(DESP_USER_KEY, JSON.stringify(data.user));
      })
      .catch(() => {
        setUser(null);
        localStorage.removeItem(DESP_TOKEN_KEY);
        localStorage.removeItem(DESP_USER_KEY);
      })
      .finally(() => setLoading(false));
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      async login(usuario, password) {
        const data = await despApi('/api/operaciones/auth/login', {
          method: 'POST',
          body: { usuario, password },
          auth: false
        });
        // Solo despacho o jefe pueden entrar al módulo.
        if (data.user?.rol !== 'despacho' && data.user?.rol !== 'jefe') {
          throw new Error('Este usuario no pertenece a Despacho');
        }
        localStorage.setItem(DESP_TOKEN_KEY, data.token);
        localStorage.setItem(DESP_USER_KEY, JSON.stringify(data.user));
        setUser(data.user);
        return data.user;
      },
      logout() {
        localStorage.removeItem(DESP_TOKEN_KEY);
        localStorage.removeItem(DESP_USER_KEY);
        setUser(null);
      }
    }),
    [user, loading]
  );

  return <DespAuthContext.Provider value={value}>{children}</DespAuthContext.Provider>;
}

export const useDespAuth = () => useContext(DespAuthContext);
