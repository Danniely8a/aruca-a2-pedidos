import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { useAuthOptional } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import PushSettings from '../notifications/PushSettings.jsx';
import {
  webAuthnDisponible,
  registroWebAuthn,
  stepUpWebAuthn,
  loginWebAuthn,
  esCancelacionWebAuthn
} from '../auth/client.js';

const LOCK_OPCIONES = [
  { id: 'off', label: 'Desactivado' },
  { id: 'reopen', label: 'Al volver a abrir la aplicación' },
  { id: '1m', label: 'Después de 1 minuto de inactividad' },
  { id: '5m', label: 'Después de 5 minutos de inactividad' },
  { id: '15m', label: 'Después de 15 minutos de inactividad' }
];

const fecha = (v) =>
  v
    ? new Date(v).toLocaleString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

// Componente de "Seguridad y acceso".
// Se usa en ventas (por defecto, con useAuth) y también en almacén/despacho
// pasando `user` y `onLogout` como props.
export default function Perfil({ user: userProp, onLogout, onClose } = {}) {
  const auth = useAuthOptional();
  const user = userProp || auth?.user;
  const seguridad = auth?.seguridad;
  const setSeguridad = auth?.setSeguridad;
  const logout = onLogout || auth?.logout;
  const toastCtx = useToast();
  const toast = toastCtx || { show: (m) => window.alert(m) };

  const [passkeys, setPasskeys] = useState([]);
  const [sesiones, setSesiones] = useState([]);
  const [prefs, setPrefs] = useState({ remember: seguridad?.persistent || false, lock_mode: seguridad?.lock_mode || 'off' });
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Reautenticación
  const [reauthOpen, setReauthOpen] = useState(null); // { accion }
  const [password, setPassword] = useState('');
  const [reauthError, setReauthError] = useState('');

  // Activar passkey
  const [deviceName, setDeviceName] = useState('');

  // Cambiar contraseña
  const [pwd, setPwd] = useState({ actual: '', nueva: '', repetir: '' });
  const [pwdMsg, setPwdMsg] = useState('');

  const cargar = async () => {
    setCargando(true);
    setError('');
    try {
      const [pks, ses, pr] = await Promise.all([
        api('/api/auth/user/passkeys'),
        api('/api/auth/user/sessions'),
        api('/api/auth/prefs')
      ]);
      setPasskeys(pks.items || []);
      setSesiones(ses.items || []);
      setPrefs({ remember: pr.remember === true, lock_mode: pr.lock_mode || 'off' });
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargar();
  }, []);

  // Ejecuta una acción; si el backend pide reautenticación, abre el modal.
  const conReauth = async (accion) => {
    setError('');
    try {
      await accion();
    } catch (e) {
      if (e?.code === 'REAUTH_REQUIRED' || e?.status === 403) {
        setReauthOpen({ accion });
        setReauthError('');
        setPassword('');
        return;
      }
      throw e;
    }
  };

  const confirmarReauth = async (e) => {
    e?.preventDefault();
    setReauthError('');
    setBusy(true);
    try {
      await api('/api/auth/reauthenticate', { method: 'POST', body: { password } });
      const pendiente = reauthOpen;
      setReauthOpen(null);
      setPassword('');
      if (pendiente) await pendiente.accion();
    } catch (err) {
      setReauthError(err.message || 'No se pudo confirmar tu identidad');
    } finally {
      setBusy(false);
    }
  };

  const reautenticarConPasskey = async () => {
    setReauthError('');
    setBusy(true);
    try {
      await stepUpWebAuthn();
      const pendiente = reauthOpen;
      setReauthOpen(null);
      if (pendiente) await pendiente.accion();
    } catch (err) {
      if (!esCancelacionWebAuthn(err)) setReauthError(err.message || 'No se pudo verificar');
    } finally {
      setBusy(false);
    }
  };

  const activarPasskey = async () => {
    if (!webAuthnDisponible()) {
      toast.show('Este dispositivo no admite Passkeys');
      return;
    }
    setBusy(true);
    try {
      await registroWebAuthn(deviceName.trim() || undefined);
      toast.show('Acceso rápido activado');
      setDeviceName('');
      await cargar();
    } catch (e) {
      if (e?.code === 'REAUTH_REQUIRED' || e?.status === 403) {
        // Pedimos reautenticación primero, y luego reintentamos el registro.
        setReauthOpen({
          accion: async () => {
            setBusy(true);
            try {
              await registroWebAuthn(deviceName.trim() || undefined);
              toast.show('Acceso rápido activado');
              await cargar();
            } catch (err2) {
              if (!esCancelacionWebAuthn(err2)) toast.show(err2.message || 'No se pudo activar');
            } finally {
              setBusy(false);
            }
          }
        });
        return;
      }
      if (!esCancelacionWebAuthn(e)) toast.show(e.message || 'No se pudo activar el acceso rápido');
    } finally {
      setBusy(false);
    }
  };

  const eliminarPasskey = async (pk) => {
    if (!window.confirm(`¿Eliminar la passkey «${pk.device_name}»?`)) return;
    try {
      await conReauth(async () => {
        await api(`/api/auth/user/passkeys/${pk.id}`, { method: 'DELETE' });
        toast.show('Passkey eliminada');
        await cargar();
      });
    } catch (e) {
      toast.show(e.message || 'No se pudo eliminar');
    }
  };

  const renombrarPasskey = async (pk) => {
    const nombre = window.prompt('Nombre del dispositivo', pk.device_name || '');
    if (!nombre) return;
    try {
      await conReauth(async () => {
        await api(`/api/auth/user/passkeys/${pk.id}`, { method: 'PATCH', body: { device_name: nombre } });
        toast.show('Nombre actualizado');
        await cargar();
      });
    } catch (e) {
      toast.show(e.message || 'No se pudo actualizar');
    }
  };

  const cerrarSesion = async (s) => {
    try {
      await conReauth(async () => {
        await api(`/api/auth/user/sessions/${s.id}`, { method: 'DELETE' });
        toast.show('Sesión cerrada');
        await cargar();
      });
    } catch (e) {
      toast.show(e.message || 'No se pudo cerrar la sesión');
    }
  };

  const cerrarOtrasSesiones = async () => {
    if (!window.confirm('¿Cerrar las demás sesiones abiertas en otros dispositivos?')) return;
    try {
      await conReauth(async () => {
        await api('/api/auth/logout-all', { method: 'POST' });
        toast.show('Otras sesiones cerradas');
        await cargar();
      });
    } catch (e) {
      toast.show(e.message || 'No se pudo cerrar las sesiones');
    }
  };

  const guardarPrefs = async (cambios) => {
    const nuevo = { ...prefs, ...cambios };
    setPrefs(nuevo);
    try {
      const r = await api('/api/auth/prefs', { method: 'PUT', body: nuevo });
      setPrefs({ remember: r.remember, lock_mode: r.lock_mode });
      setSeguridad?.((s) => ({ ...s, lock_mode: r.lock_mode, persistent: r.remember }));
      toast.show('Preferencia guardada');
    } catch (e) {
      toast.show(e.message || 'No se pudo guardar');
      await cargar();
    }
  };

  const cambiarPassword = async (e) => {
    e.preventDefault();
    setPwdMsg('');
    if (pwd.nueva.length < 6) return setPwdMsg('La nueva contraseña debe tener al menos 6 caracteres');
    if (pwd.nueva !== pwd.repetir) return setPwdMsg('Las contraseñas no coinciden');
    setBusy(true);
    try {
      await conReauth(async () => {
        await api('/api/auth/change-password', {
          method: 'POST',
          body: { currentPassword: pwd.actual, newPassword: pwd.nueva }
        });
        setPwd({ actual: '', nueva: '', repetir: '' });
        toast.show('Contraseña actualizada');
        await cargar();
      });
    } catch (err) {
      setPwdMsg(err.message || 'No se pudo cambiar la contraseña');
    } finally {
      setBusy(false);
    }
  };

  const cerrarSesionAqui = async () => {
    await logout();
    window.location.href = '/login';
  };

  if (!user) return null;

  return (
    <div className="page perfil-page">
      <div className="page-head">
        <div>
          <h1>Mi perfil</h1>
          <p className="muted">
            {user.nombre} · {user.rol}
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <section className="card seguridad-card">
        <div className="card-head">
          <div>
            <h2>Seguridad y acceso</h2>
            <p className="muted">Acceso rápido con tu dispositivo, sesiones y contraseña</p>
          </div>
        </div>

        {/* ---------- Mantener sesión iniciada ---------- */}
        <div className="seg-block">
          <label className="seg-toggle">
            <input
              type="checkbox"
              checked={prefs.remember === true}
              onChange={(e) => guardarPrefs({ remember: e.target.checked })}
            />
            <div>
              <strong>Mantener sesión iniciada</strong>
              <span className="muted">Se mantiene al cerrar el navegador o la aplicación por hasta 30 días.</span>
            </div>
          </label>
        </div>

        {/* ---------- Acceso rápido (Passkeys) ---------- */}
        <div className="seg-block">
          <div className="seg-block-head">
            <div>
              <strong>Acceso rápido (Passkeys)</strong>
              <span className="muted">
                Entra con huella digital, rostro o el bloqueo de tu dispositivo.
              </span>
            </div>
          </div>

          {passkeys.length > 0 && (
            <ul className="seg-list">
              {passkeys.map((pk) => (
                <li key={pk.id} className="seg-item">
                  <div className="seg-item-main">
                    <strong>{pk.device_name || 'Dispositivo'}</strong>
                    <span className="muted">
                      Creada {fecha(pk.created_at)} · Último uso {fecha(pk.last_used_at)}
                    </span>
                  </div>
                  <div className="seg-item-actions">
                    <button className="btn btn-ghost btn-sm" onClick={() => renombrarPasskey(pk)}>
                      Renombrar
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => eliminarPasskey(pk)}>
                      Eliminar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {webAuthnDisponible() ? (
            <div className="seg-inline">
              <input
                className="input"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Nombre del dispositivo (opcional)"
                maxLength={80}
              />
              <button className="btn btn-primary" disabled={busy} onClick={activarPasskey}>
                Activar acceso con tu dispositivo
              </button>
            </div>
          ) : (
            <div className="alert alert-info">
              Este dispositivo o navegador no admite Passkeys. Puedes seguir entrando con tu
              contraseña.
            </div>
          )}
        </div>

        {/* ---------- Bloqueo de la aplicación ---------- */}
        <div className="seg-block">
          <div className="seg-block-head">
            <div>
              <strong>Proteger acceso a la aplicación</strong>
              <span className="muted">
                Vuelve a pedir tu huella o rostro para usar la aplicación.
              </span>
            </div>
          </div>
          <select
            className="input seg-select"
            value={prefs.lock_mode}
            onChange={(e) => guardarPrefs({ lock_mode: e.target.value })}
          >
            {LOCK_OPCIONES.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          {prefs.lock_mode !== 'off' && passkeys.length === 0 && (
            <p className="muted seg-help">
              Para que el bloqueo funcione necesitas al menos una Passkey activada.
            </p>
          )}
        </div>

        {/* ---------- Notificaciones push ---------- */}
        <PushSettings onNotify={(msg) => toast.show(msg)} />

        {/* ---------- Cambiar contraseña ---------- */}
        <div className="seg-block">
          <div className="seg-block-head">
            <div>
              <strong>Cambiar contraseña</strong>
              <span className="muted">Al cambiarla se cierran las demás sesiones.</span>
            </div>
          </div>
          <form className="seg-form" onSubmit={cambiarPassword}>
            <input
              className="input"
              type="password"
              placeholder="Contraseña actual"
              autoComplete="current-password"
              value={pwd.actual}
              onChange={(e) => setPwd((p) => ({ ...p, actual: e.target.value }))}
            />
            <input
              className="input"
              type="password"
              placeholder="Nueva contraseña"
              autoComplete="new-password"
              value={pwd.nueva}
              onChange={(e) => setPwd((p) => ({ ...p, nueva: e.target.value }))}
            />
            <input
              className="input"
              type="password"
              placeholder="Repetir nueva contraseña"
              autoComplete="new-password"
              value={pwd.repetir}
              onChange={(e) => setPwd((p) => ({ ...p, repetir: e.target.value }))}
            />
            {pwdMsg && <div className="alert alert-error">{pwdMsg}</div>}
            <button className="btn btn-primary" disabled={busy}>
              Cambiar contraseña
            </button>
          </form>
        </div>

        {/* ---------- Sesiones activas ---------- */}
        <div className="seg-block">
          <div className="seg-block-head">
            <div>
              <strong>Sesiones activas</strong>
              <span className="muted">Dispositivos donde tienes la sesión iniciada.</span>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={cerrarOtrasSesiones}>
              Cerrar otras sesiones
            </button>
          </div>
          {sesiones.length === 0 ? (
            <p className="muted">{cargando ? 'Cargando…' : 'Sin sesiones activas'}</p>
          ) : (
            <ul className="seg-list">
              {sesiones.map((s) => (
                <li key={s.id} className="seg-item">
                  <div className="seg-item-main">
                    <strong>
                      {s.actual ? 'Este dispositivo' : describirDispositivo(s.user_agent)}{' '}
                      {s.actual && <span className="seg-tag">Actual</span>}
                    </strong>
                    <span className="muted">
                      {s.method === 'passkey' ? 'Acceso rápido' : 'Contraseña'} · Último uso{' '}
                      {fecha(s.last_seen_at)} · {s.persistent ? 'Mantener sesión' : 'Sesión temporal'}
                    </span>
                  </div>
                  {!s.actual && (
                    <div className="seg-item-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => cerrarSesion(s)}>
                        Cerrar
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="seg-block seg-footer">
          <button className="btn btn-ghost" onClick={cerrarSesionAqui}>
            Cerrar sesión
          </button>
        </div>
      </section>

      {/* Modal de reautenticación */}
      {reauthOpen && (
        <div className="modal-backdrop" onClick={() => setReauthOpen(null)}>
          <div className="modal modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h2>Confirma tu identidad</h2>
                <span className="muted">Por seguridad, vuelve a verificar antes de continuar</span>
              </div>
              <button className="icon-btn" onClick={() => setReauthOpen(null)} aria-label="Cerrar">
                ✕
              </button>
            </div>
            <div className="modal-body">
              <form onSubmit={confirmarReauth}>
                <label className="field">
                  <span>Contraseña</span>
                  <input
                    className="input"
                    type="password"
                    value={password}
                    autoFocus
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                  />
                </label>
                {reauthError && <div className="alert alert-error">{reauthError}</div>}
                <button className="btn btn-primary btn-block" disabled={busy || !password}>
                  {busy ? 'Verificando…' : 'Confirmar'}
                </button>
                {passkeys.length > 0 && webAuthnDisponible() && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-block"
                    style={{ marginTop: 10 }}
                    disabled={busy}
                    onClick={reautenticarConPasskey}
                  >
                    Usar tu dispositivo
                  </button>
                )}
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function describirDispositivo(ua) {
  const s = String(ua || '');
  if (/iphone|ipad|ipod/i.test(s)) return 'iPhone / iPad';
  if (/android/i.test(s)) return 'Android';
  if (/macintosh|mac os/i.test(s)) return 'Mac';
  if (/windows/i.test(s)) return 'Windows';
  if (/linux/i.test(s)) return 'Linux';
  return 'Dispositivo';
}
