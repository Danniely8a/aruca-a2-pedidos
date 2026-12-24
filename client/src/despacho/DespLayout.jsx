import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import { useDespAuth } from './DespAuthContext.jsx';
import PasskeyPrompt from '../auth/PasskeyPrompt.jsx';
import NotificationBell from '../notifications/NotificationBell.jsx';

export default function DespLayout() {
  const { user, logout, sugerirPasskey, descartarSugerenciaPasskey } = useDespAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const NAV = [
    { to: '/despacho', label: 'Entregas', short: 'Entregas', icon: 'DP', end: true },
    { to: '/despacho/reportes', label: 'Reportes', short: 'Tiempos', icon: 'RE' },
    { to: '/despacho/perfil', label: 'Mi perfil', short: 'Perfil', icon: 'SE' }
  ];

  const cerrarSesion = async () => {
    await logout();
    navigate('/despacho/login', { replace: true });
  };

  return (
    <div className="shell ops-shell">
      <aside className={`sidebar ${open ? 'is-open' : ''}`}>
        <div className="sidebar-brand">
          <Logo size={38} />
          <div>
            <strong>Aruca Despacho</strong>
            <span>Entregas de pedidos</span>
          </div>
        </div>

        <nav className="nav">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              onClick={() => setOpen(false)}
            >
              <span className="nav-icon ops-nav-icon">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="user-chip">
            <div className="avatar">{(user?.nombre || '?').charAt(0).toUpperCase()}</div>
            <div className="user-meta">
              <strong>{user?.nombre}</strong>
              <span>Despacho</span>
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
          <div className="topbar-title">Despacho de pedidos</div>
          <span className="ops-topbar-badge">DESPACHO</span>
          <NotificationBell />
        </header>

        <main className="content">
          <Outlet />
        </main>

        <footer className="site-footer">Aruca Maquinarias C.A. · Despacho</footer>
      </div>

      <nav className="mobile-nav" aria-label="Menú de despacho">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `mobile-nav-link ${isActive ? 'active' : ''}`}
            onClick={() => setOpen(false)}
          >
            <span className="mobile-nav-icon">{item.icon}</span>
            <span>{item.short}</span>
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
