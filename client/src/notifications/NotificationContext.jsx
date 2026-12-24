import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { sincronizarPush } from './push.js';

const NotificationContext = createContext(null);

// Campana de notificaciones compartida por los tres módulos.
// Mantiene el contador de no leídas y la lista (últimas 40).
export function NotificationProvider({ children }) {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const timer = useRef(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('/api/notifications');
      setItems(data.items || []);
      setUnread(Number(data.unread || 0));
      setError('');
    } catch (e) {
      setError(e.message || 'No se pudieron cargar las notificaciones');
    } finally {
      setLoading(false);
    }
  }, []);

  const contar = useCallback(async () => {
    try {
      const data = await api('/api/notifications/unread-count');
      setUnread(Number(data.unread || 0));
    } catch {
      // sin conexión o sin sesión: no es crítico
    }
  }, []);

  // Carga inicial + sondeo (para ver llegar notificaciones sin recargar).
  useEffect(() => {
    cargar();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') contar();
    }, 30000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') contar();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [cargar, contar]);

  // Si el usuario ya dio permiso antes, volver a registrar el token FCM y
  // escuchar mensajes en primer plano (refresca la campana).
  useEffect(() => {
    sincronizarPush({
      onForeground: () => {
        contar();
        if (open) cargar();
      }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const abrir = useCallback(async () => {
    setOpen((v) => {
      const nuevo = !v;
      if (nuevo) cargar();
      return nuevo;
    });
  }, [cargar]);

  const cerrar = useCallback(() => setOpen(false), []);

  const marcarLeida = useCallback(async (id) => {
    setItems((lst) => lst.map((i) => (i.id === id ? { ...i, read: true } : i)));
    setUnread((n) => Math.max(0, n - 1));
    try {
      const data = await api(`/api/notifications/${id}/read`, { method: 'POST' });
      setUnread(Number(data.unread ?? 0));
    } catch {}
  }, []);

  const marcarTodas = useCallback(async () => {
    setItems((lst) => lst.map((i) => ({ ...i, read: true })));
    setUnread(0);
    try {
      await api('/api/notifications/read-all', { method: 'POST' });
    } catch {}
  }, []);

  const value = useMemo(
    () => ({
      items,
      unread,
      open,
      loading,
      error,
      abrir,
      cerrar,
      cargar,
      contar,
      marcarLeida,
      marcarTodas
    }),
    [items, unread, open, loading, error, abrir, cerrar, cargar, contar, marcarLeida, marcarTodas]
  );

  useEffect(() => () => clearTimeout(timer.current), []);

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export const useNotifications = () => useContext(NotificationContext) || null;
