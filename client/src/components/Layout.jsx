import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import Logo from './Logo.jsx';
import Footer from './Footer.jsx';
import ServerStatus from './ServerStatus.jsx';
import InstallApp from './InstallApp.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import PasskeyPrompt from '../auth/PasskeyPrompt.jsx';
import NotificationBell from '../notifications/NotificationBell.jsx';

export default function Layout() {
  const { user, logout, sugerirPasskey, descartarSugerenciaPasskey } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const NAV = [
    { to: '/', label: 'Inicio', short: 'Inicio', icon: '◈' },
    { to: '/pedido', label: 'Montar documento', short: 'Montar', icon: '＋' },
    { to: '/productos', label: 'Productos', short: 'Productos', icon: '▦' },
    { to: '/clientes', label: 'Clientes', short: 'Clientes', icon: '☺' },
    { to: '/pedidos', label: 'Historial', short: 'Historial', icon: '≣' },
    { to: '/cuentas-por-cobrar', label: 'Cuentas por cobrar', short: 'Cobros', icon: '₵' },
    { to: '/reportes', label: 'Reportes', short: 'Reportes', icon: '▥' },
    { to: '/perfil', label: 'Mi perfil', short: 'Perfil', icon: '◉' },
    ...(user?.rol === 'admin'
      ? [{ to: '/configuracion', label: 'Configuración', short: 'Config.', icon: '⚙' }]
      : [])
  ];

  const MOBILE_NAV = NAV.filter((item) =>
    ['/', '/pedido', '/productos', '/clientes', '/pedidos', '/cuentas-por-cobrar'].includes(item.to)
  );

  const cerrarSesion = async () => {
    await logout();
    cart.reset();
    navigate('/login');
  };

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? 'is-open' : ''}`}>
        <div className="sidebar-brand">
          <Logo size={38} />
          <div>
            <strong>A2 Pedidos</strong>
            <span>Plataforma de montaje</span>
          </div>
        </div>

        <nav className="nav">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              onClick={() => setOpen(false)}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
              {item.to === '/pedido' && cart.count > 0 && (
                <span className="badge">{cart.count}</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          <button
            type="button"
            className="user-chip user-chip-link"
            onClick={() => {
              setOpen(false);
              navigate('/perfil');
            }}
          >
            <div className="avatar">{(user?.nombre || '?').charAt(0).toUpperCase()}</div>
            <div className="user-meta">
              <strong>{user?.nombre}</strong>
              <span>{user?.rol === 'admin' ? 'Administrador' : 'Vendedor'} · Seguridad</span>
            </div>
          </button>
          <InstallApp />
          <button className="btn btn-ghost btn-block" onClick={cerrarSesion}>
            Cerrar sesión
          </button>
        </div>
      </aside>

      {open && <div className="backdrop" onClick={() => setOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <button className="icon-btn" onClick={() => setOpen((v) => !v)} aria-label="Menú">
            ☰
          </button>
          <div className="topbar-title">Sistema A2 · Pedidos externos</div>
          <ServerStatus />
          <NotificationBell />
          <button className="btn btn-primary" onClick={() => navigate('/pedido')}>
            Montar documento
            {cart.count > 0 && <span className="badge badge-light">{cart.count}</span>}
          </button>
        </header>

        <main className="content">
          <Outlet />
        </main>

        <Footer />
      </div>

      <nav className="mobile-nav" aria-label="Menú principal">
        {MOBILE_NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className={({ isActive }) =>
              `mobile-nav-link ${isActive ? 'active' : ''}`
            }
            onClick={() => setOpen(false)}
          >
            <span className="mobile-nav-icon">{item.icon}</span>
            <span>{item.short || item.label}</span>
            {item.to === '/pedido' && cart.count > 0 && (
              <span className="mobile-nav-badge">{cart.count}</span>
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
