import { useState } from 'react';
import { webAuthnDisponible, registroWebAuthn } from './client.js';

// Ventana opcional "Activa el acceso rápido" que se muestra tras iniciar
// sesión y comprobar que el dispositivo admite WebAuthn.
export default function PasskeyPrompt({ onDone, onSkip }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deviceName, setDeviceName] = useState(nombreDispositivoPorDefecto());

  const disponible = webAuthnDisponible();

  const activar = async () => {
    setError('');
    setBusy(true);
    try {
      // El login por contraseña recién hecho ya cuenta como reautenticación
      // reciente en el servidor. Si aun así lo exige, se pide confirmar.
      await registroWebAuthn(deviceName.trim() || 'Dispositivo');
      onDone?.();
    } catch (e) {
      if (e?.code === 'CANCELLED') {
        setBusy(false);
        return;
      }
      setError(
        e?.status === 403
          ? 'Por seguridad, confirma tu identidad en «Mi perfil → Seguridad y acceso» y vuelve a intentarlo.'
          : e?.message || 'No se pudo activar el acceso rápido.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop passkey-prompt-backdrop" onClick={onSkip}>
      <div className="modal passkey-prompt" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>Activa el acceso rápido</h2>
            <span className="muted">Entra sin escribir tu contraseña</span>
          </div>
          <button className="icon-btn" onClick={onSkip} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <div className="modal-body passkey-prompt-body">
          <div className="passkey-icon" aria-hidden="true">
            <IconoHuella />
          </div>
          <p>
            Accede a tu cuenta utilizando la huella digital, el reconocimiento facial o
            el bloqueo de tu dispositivo.
          </p>
          {!disponible ? (
            <div className="alert alert-info">
              Este dispositivo o navegador no admite Passkeys. Puedes seguir entrando con tu
              correo y contraseña.
            </div>
          ) : (
            <>
              <label className="field">
                <span>Nombre del dispositivo</span>
                <input
                  className="input"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  maxLength={80}
                  placeholder="Mi teléfono"
                />
              </label>
              {error && <div className="alert alert-error">{error}</div>}
              <div className="passkey-prompt-actions">
                <button className="btn btn-primary btn-block btn-lg" disabled={busy} onClick={activar}>
                  {busy ? 'Activando…' : 'Activar acceso rápido'}
                </button>
                <button className="btn btn-ghost btn-block" disabled={busy} onClick={onSkip}>
                  Ahora no
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function nombreDispositivoPorDefecto() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/iphone|ipad|ipod/i.test(ua)) return 'iPhone / iPad';
  if (/android/i.test(ua)) return 'Android';
  if (/macintosh|mac os/i.test(ua)) return 'Mac';
  if (/windows/i.test(ua)) return 'Windows';
  if (/linux/i.test(ua)) return 'Linux';
  return 'Mi dispositivo';
}

export function IconoHuella({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
      <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
      <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
      <path d="M2 12a10 10 0 0 1 18-6" />
      <path d="M2 16h.01" />
      <path d="M21.8 16c.2-2 .131-5.354 0-6" />
      <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
      <path d="M8.65 22c.21-.66.45-1.32.57-2" />
      <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
    </svg>
  );
}

export function IconoEscudo({ size = 34 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
