import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { stepUpWebAuthn, esCancelacionWebAuthn, webAuthnDisponible } from './client.js';
import { IconoHuella, IconoEscudo } from './PasskeyPrompt.jsx';

const MINUTOS = { '1m': 1, '5m': 5, '15m': 15 };

// Bloqueo de la aplicación ("Proteger acceso a la aplicación").
// El backend también exige reautenticación reciente para operaciones
// sensibles, así que el bloqueo no es solo visual.
export default function AppLock({ children }) {
  const [lockMode, setLockMode] = useState('off');
  const [locked, setLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [hasPasskey, setHasPasskey] = useState(false);
  const [activado, setActivado] = useState(false);
  const lastActive = useRef(Date.now());

  // Cargar prefs/sesión al montar.
  useEffect(() => {
    let cancel = false;
    api('/api/auth/session', { auth: false })
      .then((d) => {
        if (cancel || !d.authenticated) return;
        setLockMode(d.lock_mode || 'off');
        setHasPasskey(d.hasPasskey === true);
        setActivado(true);
        // Si el bloqueo es "al reabrir" y la última actividad fue en una
        // sesión anterior, pedimos desbloqueo.
        const last = d.last_unlock_at ? new Date(d.last_unlock_at).getTime() : 0;
        if (d.lock_mode === 'reopen') setLocked(true);
        else if (MINUTOS[d.lock_mode]) {
          const transcurrido = Date.now() - (last || 0);
          if (last && transcurrido > MINUTOS[d.lock_mode] * 60000) setLocked(true);
        }
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, []);

  // Refrescar prefs cuando la pestaña vuelve a ser visible (puede haber cambiado en Perfil).
  const refrescarPrefs = useCallback(() => {
    api('/api/auth/prefs', { auth: false })
      .then((p) => {
        setLockMode(p.lock_mode || 'off');
        if (p.lock_mode === 'reopen' && document.visibilityState === 'hidden') setLocked(true);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refrescarPrefs();
        if (MINUTOS[lockMode]) {
          const inactivo = Date.now() - lastActive.current;
          if (inactivo > MINUTOS[lockMode] * 60000) setLocked(true);
        } else if (lockMode === 'reopen') {
          const inactivo = Date.now() - lastActive.current;
          // Si estuvo oculta > 30s, se considera "volver a abrir".
          if (inactivo > 30000) setLocked(true);
        }
      } else if (lockMode === 'reopen') {
        // Al ocultarse (cambiar de app / cerrar PWA) marcamos para bloquear al volver.
        lastActive.current = Date.now();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [lockMode, refrescarPrefs]);

  // Actividad del usuario (para inactividad).
  useEffect(() => {
    if (!MINUTOS[lockMode]) return undefined;
    const touch = () => {
      if (!locked) lastActive.current = Date.now();
    };
    const eventos = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    eventos.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    return () => eventos.forEach((e) => window.removeEventListener(e, touch));
  }, [lockMode, locked]);

  // Comprobación periódica de inactividad.
  useEffect(() => {
    if (!MINUTOS[lockMode]) return undefined;
    const id = setInterval(() => {
      if (locked) return;
      if (Date.now() - lastActive.current > MINUTOS[lockMode] * 60000) setLocked(true);
    }, 15000);
    return () => clearInterval(id);
  }, [lockMode, locked]);

  const desbloquearConPasskey = async () => {
    setError('');
    setUnlocking(true);
    try {
      await stepUpWebAuthn();
      setLocked(false);
      lastActive.current = Date.now();
    } catch (e) {
      if (!esCancelacionWebAuthn(e)) setError(e.message || 'No se pudo verificar');
    } finally {
      setUnlocking(false);
    }
  };

  const desbloquearConPassword = async (e) => {
    e.preventDefault();
    setError('');
    setUnlocking(true);
    try {
      await api('/api/auth/unlock', { method: 'POST', body: { password } });
      setPassword('');
      setLocked(false);
      lastActive.current = Date.now();
    } catch (err) {
      setError(err.message || 'No se pudo desbloquear');
    } finally {
      setUnlocking(false);
    }
  };

  if (!activado) return children;

  return (
    <>
      {children}
      {locked && (
        <div className="applock-backdrop" role="dialog" aria-modal="true" aria-label="Desbloquea la aplicación">
          <form className="applock-card" onSubmit={desbloquearConPassword}>
            <div className="applock-icon">
              <IconoEscudo size={40} />
            </div>
            <h2>Desbloquea la aplicación</h2>
            <p className="muted">Confirma tu identidad para continuar.</p>

            {error && <div className="alert alert-error">{error}</div>}

            {hasPasskey && webAuthnDisponible() && (
              <button
                type="button"
                className="btn btn-passkey btn-block btn-lg"
                disabled={unlocking}
                onClick={desbloquearConPasskey}
              >
                <IconoHuella size={20} />
                <span>{unlocking ? 'Verificando…' : 'Desbloquear con tu dispositivo'}</span>
              </button>
            )}

            {hasPasskey && webAuthnDisponible() && (
              <div className="login-divider">
                <span>o usa tu contraseña</span>
              </div>
            )}

            <label className="field" style={{ textAlign: 'left' }}>
              <span>Contraseña</span>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
            </label>
            <button className="btn btn-ghost btn-block" disabled={unlocking || !password}>
              {unlocking ? 'Verificando…' : 'Usar contraseña'}
            </button>
          </form>
        </div>
      )}
    </>
  );
}
