import { IconoHuella } from './PasskeyPrompt.jsx';

// Tarjeta-botón principal para el acceso con Passkey (WebAuthn).
// Mantiene el texto sencillo ("Acceder con Passkey") y muestra un subtítulo
// con el mecanismo que usará el dispositivo (huella, Face ID, PIN…).
export default function BotonPasskey({ onClick, loading = false, disabled = false }) {
  return (
    <button
      type="button"
      className="passkey-login-card"
      onClick={onClick}
      disabled={disabled || loading}
      aria-label="Acceder con Passkey"
    >
      <span className="passkey-login-icon" aria-hidden="true">
        <IconoHuella size={30} />
      </span>
      <span className="passkey-login-text">
        <span className="passkey-login-title">
          {loading ? 'Verificando tu dispositivo…' : 'Acceder con Passkey'}
        </span>
        <span className="passkey-login-sub">
          Huella, rostro o PIN
        </span>
      </span>
      <span className="passkey-login-arrow" aria-hidden="true">
        {loading ? <span className="passkey-spinner" /> : '→'}
      </span>
    </button>
  );
}
