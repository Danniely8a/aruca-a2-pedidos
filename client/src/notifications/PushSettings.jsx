import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import {
  activarPush,
  desactivarPush,
  enviarPruebaPush,
  firebaseConfigurado,
  permisoNotificaciones,
  pushSoportado
} from './push.js';
import { NotifIcon } from './NotifIcons.jsx';

// Configuración de notificaciones push en "Mi perfil".
// El permiso del navegador se pide SOLO con la acción del usuario.
export default function PushSettings({ onNotify }) {
  const [prefs, setPrefs] = useState({ enabled: false, devices: 0, push_server: null });
  const [permiso, setPermiso] = useState(() => permisoNotificaciones());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const soportado = pushSoportado();
  const configurado = firebaseConfigurado();

  const cargar = async () => {
    try {
      const p = await api('/api/notifications/push/prefs');
      setPrefs(p);
      setPermiso(permisoNotificaciones());
    } catch (e) {
      setError(e.message || 'No se pudo consultar la configuración');
    }
  };

  useEffect(() => {
    cargar();
  }, []);

  const avisar = (msg) => {
    if (onNotify) onNotify(msg);
    else setInfo(msg);
  };

  const activar = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await activarPush();
      await cargar();
      avisar('Notificaciones activadas en este dispositivo.');
    } catch (e) {
      setError(e.message || 'No se pudieron activar las notificaciones');
      setPermiso(permisoNotificaciones());
    } finally {
      setBusy(false);
    }
  };

  const desactivar = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await desactivarPush();
      await cargar();
      avisar('Notificaciones desactivadas.');
    } catch (e) {
      setError(e.message || 'No se pudieron desactivar');
    } finally {
      setBusy(false);
    }
  };

  const probar = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await enviarPruebaPush();
      avisar(
        prefs.enabled && permiso === 'granted'
          ? 'Notificación de prueba enviada.'
          : 'Notificación de prueba añadida a la campana (activa el push en este dispositivo para recibirla también como notificación).'
      );
    } catch (e) {
      setError(e.message || 'No se pudo enviar la prueba');
    } finally {
      setBusy(false);
    }
  };

  const activo = prefs.enabled === true && permiso === 'granted';

  return (
    <div className="seg-block push-settings">
      <div className="seg-block-head">
        <div>
          <strong>
            <span className="push-title-icon">
              <NotifIcon tipo="nuevo_pedido" size={16} />
            </span>{' '}
            Notificaciones push
          </strong>
          <span className="muted">
            Avisos de nuevos pedidos, preparación, despacho, entrega, incidencias y anulaciones.
          </span>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-info">{info}</div>}

      <div className="push-status-row">
        <span className={`push-chip ${activo ? 'is-on' : 'is-off'}`}>
          {activo ? 'Activadas en este dispositivo' : 'Desactivadas en este dispositivo'}
        </span>
        <span className="muted push-devices">
          {prefs.devices || 0} dispositivo{(prefs.devices || 0) === 1 ? '' : 's'} registrado
          {(prefs.devices || 0) === 1 ? '' : 's'}
        </span>
      </div>

      {!soportado && (
        <p className="muted seg-help">
          Este navegador no admite notificaciones push (o no estás en una página segura).
          Las notificaciones seguirán apareciendo en la campana.
        </p>
      )}
      {soportado && !configurado && (
        <p className="muted seg-help">
          Las notificaciones push aún no están configuradas en el servidor. La campana
          de la aplicación sigue funcionando.
        </p>
      )}
      {permiso === 'denied' && (
        <p className="muted seg-help">
          Has bloqueado las notificaciones para este sitio. Actívalas de nuevo en los
          ajustes del navegador y vuelve a intentar.
        </p>
      )}

      <div className="push-actions">
        {!activo && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={activar}
            disabled={busy || !soportado || !configurado || permiso === 'denied'}
          >
            {busy ? 'Activando…' : 'Activar notificaciones'}
          </button>
        )}
        {activo && (
          <button type="button" className="btn btn-ghost" onClick={desactivar} disabled={busy}>
            {busy ? 'Procesando…' : 'Desactivar notificaciones'}
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={probar} disabled={busy}>
          Enviar notificación de prueba
        </button>
      </div>
    </div>
  );
}
