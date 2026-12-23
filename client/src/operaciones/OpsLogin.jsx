import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOpsAuth } from './OpsAuthContext.jsx';
import { webAuthnDisponible, esCancelacionWebAuthn } from '../auth/client.js';
import LoginShell from '../login/LoginShell.jsx';

export default function OpsLogin() {
  const { login, loginPasskey } = useOpsAuth();
  const navigate = useNavigate();
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [persistente, setPersistente] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);

  const passkeySoportado = webAuthnDisponible();

  const accederConPasskey = async () => {
    setError('');
    setPasskeyLoading(true);
    try {
      await loginPasskey({ usuario: usuario.trim() || undefined, persistent: persistente });
      navigate('/operaciones', { replace: true });
    } catch (e) {
      if (!esCancelacionWebAuthn(e)) setError(e.message || 'No se pudo usar el acceso rápido');
    } finally {
      setPasskeyLoading(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!usuario.trim() || !password) {
      setError('Correo y contraseña son obligatorios');
      return;
    }
    setLoading(true);
    try {
      await login(usuario.trim(), password, persistente);
      navigate('/operaciones', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <LoginShell
      modo="almacen"
      titulo="Aruca Almacén"
      subtitulo="MÓDULO DE OPERACIONES"
      heading="Acceso de almacén"
      headingSub="Ingresa con tu cuenta de operaciones"
      usuarioLabel="Correo"
      usuarioPlaceholder="operario@arucamaquinarias.com"
      usuarioTipo="email"
      iconoUsuario="mail"
      botonTexto="Entrar a operaciones"
      botonCargando="Validando…"
      passkeySoportado={passkeySoportado}
      passkeyLoading={passkeyLoading}
      loading={loading}
      error={error}
      usuario={usuario}
      onUsuario={setUsuario}
      password={password}
      onPassword={setPassword}
      showPass={showPass}
      onTogglePass={() => setShowPass((v) => !v)}
      persistente={persistente}
      onPersistente={setPersistente}
      onLogin={submit}
      onPasskey={accederConPasskey}
      nota="Si no tienes acceso, solicita tus credenciales al jefe de almacén."
    />
  );
}
