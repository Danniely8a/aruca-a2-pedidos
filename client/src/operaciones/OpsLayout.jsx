import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import { useOpsAuth } from './OpsAuthContext.jsx';
import { opsApi } from './api.js';
import PasskeyPrompt from '../auth/PasskeyPrompt.jsx';
import NotificationBell from '../notifications/NotificationBell.jsx';

export default function OpsLayout() {
  const { user, logout, sugerirPasskey, descartarSugerenciaPasskey } = useOpsAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [pendientes, setPendientes] = useState(0);
  const esJefe = user?.rol === 'jefe';

  // Contador de pedidos por atender visible desde cualquier pantalla.
  useEffect(() => {
    let cancel = false;
    const cargar = () => {
      if (document.hidden) return;
      opsApi('/api/operaciones/pedidos')
        .then((d) => {
          if (cancel) return;
          const n = (d.items || []).filter(
            (p) => p.fase === 'pendiente' || p.fase === 'asignado' || p.fase === 'en_proceso'
          ).length;
          setPendientes(n);
        })
        .catch(() => {});
    };
    cargar();
    const id = setInterval(cargar, 30000);
    document.addEventListener('visibilitychange', cargar);
    return () => {
      cancel = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', cargar);
    };
  }, []);

  const NAV = [
    { to: '/operaciones', label: 'Inicio', short: 'Inicio', icon: 'IN' },
    { to: '/operaciones/pedidos', label: 'Pedidos', short: 'Pedidos', icon: 'PE' },
    ...(esJefe
      ? [
          { to: '/operaciones/operarios', label: 'Operarios', short: 'Equipo', icon: 'OP' },
          { to: '/operaciones/reportes', label: 'Reportes', short: 'Tiempos', icon: 'RE' }
        ]
      : []),
    { to: '/operaciones/perfil', label: 'Mi perfil', short: 'Perfil', icon: 'SE' }
  ];

  const cerrarSesion = async () => {
    await logout();
    navigate('/operaciones/login', { replace: true });
  };

  return (
    <div className="shell ops-shell">
      <aside className={`sidebar ${open ? 'is-open' : ''}`}>
        <div className="sidebar-brand">
          <Logo size={38} />
          <div>
            <strong>Aruca Almacén</strong>
            <span>Módulo de operaciones</span>
          </div>
        </div>

        <nav className="nav">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/operaciones'}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              onClick={() => setOpen(false)}
            >
              <span className="nav-icon ops-nav-icon">{item.icon}</span>
              {item.label}
              {item.to === '/operaciones/pedidos' && pendientes > 0 && (
                <span className="badge">{pendientes}</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="user-chip">
            <div className="avatar">{(user?.nombre || '?').charAt(0).toUpperCase()}</div>
            <div className="user-meta">
              <strong>{user?.nombre}</strong>
              <span>{esJefe ? 'Jefe de almacén' : 'Operario de almacén'}</span>
            </div>
          </div>
          <button className="btn btn-ghost btn-block" onClick={cerrarSesion}>
            Cerrar sesión
          </button>
        </div>
      </aside>

      {open && <div className="backdrop" onClick={() => setOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <button className="icon-btn" onClick={() => setOpen((v) => !v)} aria-label="Menú">
            ≡
          </button>
          <div className="topbar-title">Operaciones de almacén</div>
          <span className="ops-topbar-badge">ALMACÉN</span>
          <NotificationBell />
        </header>

        <main className="content">
          <Outlet />
        </main>

        <footer className="site-footer">
          Aruca Maquinarias C.A. · Módulo de operaciones
        </footer>
      </div>

      <nav className="mobile-nav" aria-label="Menú de operaciones">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/operaciones'}
            className={({ isActive }) =>
              `mobile-nav-link ${isActive ? 'active' : ''}`
            }
            onClick={() => setOpen(false)}
          >
            <span className="mobile-nav-icon">{item.icon}</span>
            <span>{item.short}</span>
            {item.to === '/operaciones/pedidos' && pendientes > 0 && (
              <span className="mobile-nav-badge">{pendientes}</span>
            )}
          </NavLink>
        ))}
      </nav>
      {sugerirPasskey && (
        <PasskeyPrompt
          onDone={descartarSugerenciaPasskey}
          onSkip={descartarSugerenciaPasskey}
        />
      )}
    </div>
  );
}
