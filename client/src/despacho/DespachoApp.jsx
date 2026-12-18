import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { DespAuthProvider, useDespAuth } from './DespAuthContext.jsx';
import DespLogin from './DespLogin.jsx';
import DespLayout from './DespLayout.jsx';
import DespHome from './DespHome.jsx';
import DespReports from './DespReports.jsx';
import DespPerfil from './DespPerfil.jsx';

function Splash() {
  return (
    <div className="splash">
      <div className="spinner" />
      <span>Cargando despacho…</span>
    </div>
  );
}

function DespProtected() {
  const { user, loading } = useDespAuth();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/despacho/login" replace />;
  if (user.rol !== 'despacho' && user.rol !== 'jefe') {
    return <Navigate to="/despacho/login" replace />;
  }
  return <Outlet />;
}

function DespLoginRoute() {
  const { user, loading } = useDespAuth();
  if (loading) return <Splash />;
  if (user) return <Navigate to="/despacho" replace />;
  return <DespLogin />;
}

export default function DespachoApp() {
  return (
    <DespAuthProvider>
      <Routes>
        <Route path="/despacho/login" element={<DespLoginRoute />} />
        <Route element={<DespProtected />}>
          <Route element={<DespLayout />}>
            <Route path="/despacho" element={<DespHome />} />
            <Route path="/despacho/perfil" element={<DespPerfil />} />
            <Route path="/despacho/reportes" element={<DespReports />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/despacho" replace />} />
      </Routes>
    </DespAuthProvider>
  );
}
