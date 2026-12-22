import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDespAuth } from './DespAuthContext.jsx';
import { webAuthnDisponible, esCancelacionWebAuthn } from '../auth/client.js';
import LoginShell from '../login/LoginShell.jsx';

export default function DespLogin() {
  const { login, loginPasskey } = useDespAuth();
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
      navigate('/despacho', { replace: true });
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
      navigate('/despacho', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <LoginShell
      modo="despacho"
      titulo="Aruca Despacho"
      subtitulo="MÓDULO DE ENTREGAS"
      heading="Acceso de despacho"
      headingSub="Ingresa con tu cuenta de despacho"
      usuarioLabel="Correo"
      usuarioPlaceholder="leo@aruca.com"
      usuarioTipo="email"
      iconoUsuario="mail"
      botonTexto="Entrar a despacho"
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
    />
  );
}
