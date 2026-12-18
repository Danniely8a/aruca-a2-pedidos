import { useDespAuth } from './DespAuthContext.jsx';
import PerfilSeguridad from '../pages/Perfil.jsx';

// Perfil de despacho: reutiliza la sección "Seguridad y acceso" de ventas.
export default function DespPerfil() {
  const { user, logout } = useDespAuth();

  const cerrarSesion = async () => {
    await logout();
    window.location.href = '/despacho/login';
  };

  return <PerfilSeguridad user={user} onLogout={cerrarSesion} />;
}
