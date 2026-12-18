import { useOpsAuth } from './OpsAuthContext.jsx';
import PerfilSeguridad from '../pages/Perfil.jsx';

// Perfil de almacén: reutiliza la sección "Seguridad y acceso" de ventas.
export default function OpsPerfil() {
  const { user, logout } = useOpsAuth();

  const cerrarSesion = async () => {
    await logout();
    window.location.href = '/operaciones/login';
  };

  return <PerfilSeguridad user={user} onLogout={cerrarSesion} />;
}
