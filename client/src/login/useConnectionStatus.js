import { useEffect, useState } from 'react';
import { api } from '../api/client.js';

// Estado real de conexión con A2 (mismo endpoint que ServerStatus).
export function useConnectionStatus() {
  const [estado, setEstado] = useState('check');

  useEffect(() => {
    let vivo = true;

    const ping = async () => {
      try {
        const h = await api('/api/health', { auth: false });
        if (vivo) setEstado(h.ok && h.connected ? 'ok' : 'down');
      } catch {
        if (vivo) setEstado('down');
      }
    };

    ping();
    const id = setInterval(ping, 30000);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, []);

  return {
    estado,
    etiqueta:
      estado === 'ok'
        ? 'Conectado con a2'
        : estado === 'down'
          ? 'Sin conexión con a2'
          : 'Verificando conexión…'
  };
}
