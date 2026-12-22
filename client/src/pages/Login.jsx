import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api/client.js';
import { webAuthnDisponible, esCancelacionWebAuthn } from '../auth/client.js';
import LoginShell from '../login/LoginShell.jsx';

export default function Login() {
  const { login, loginPasskey } = useAuth();
  const navigate = useNavigate();
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [persistente, setPersistente] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [demo, setDemo] = useState(false);

  const passkeySoportado = webAuthnDisponible();

  useEffect(() => {
    api('/api/health', { auth: false })
      .then((h) => setDemo(h.mode === 'demo'))
      .catch(() => {});
  }, []);

  const accederConPasskey = async () => {
    setError('');
    setPasskeyLoading(true);
    try {
      await loginPasskey({ usuario: usuario.trim() || undefined, persistent: persistente });
      navigate('/', { replace: true });
    } catch (e) {
      if (!esCancelacionWebAuthn(e)) {
        setError(e.message || 'No se pudo usar el acceso rápido');
      }
    } finally {
      setPasskeyLoading(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!usuario.trim() || !password) {
      setError('Usuario y contraseña son obligatorios');
      return;
    }
    setLoading(true);
    try {
      await login(usuario.trim(), password, persistente);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <LoginShell
      modo="ventas"
      titulo="A2 Pedidos"
      subtitulo="MÓDULO COMERCIAL"
      heading="Iniciar sesión"
      headingSub="Ingresa con tu cuenta de vendedor"
      usuarioLabel="Usuario o correo"
      usuarioPlaceholder="vendedor@empresa.com"
      usuarioTipo="text"
      iconoUsuario="mail"
      botonTexto="Iniciar sesión"
      botonCargando="Iniciando sesión…"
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
      demo={demo}
    />
  );
}
