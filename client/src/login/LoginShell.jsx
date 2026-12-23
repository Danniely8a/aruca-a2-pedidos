import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconFingerprint,
  IconUserRound,
  IconMail,
  IconLockKeyhole,
  IconEye,
  IconEyeOff,
  IconBoxes,
  IconShoppingBag,
  IconTruck,
  IconChevronRight,
  IconLoader
} from './LoginIcons.jsx';
import { HeaderWaves, FooterWaves, WarehouseArt } from './LoginWaves.jsx';
import { useConnectionStatus } from './useConnectionStatus.js';

const ETIQUETA_CONEXION = {
  ok: 'Conectado con a2',
  down: 'Sin conexión con a2',
  check: 'Verificando conexión…'
};

// Pantalla de inicio de sesión premium compartida.
// `modo`:
//   'ventas'     -> A2 Pedidos (MÓDULO COMERCIAL) + tarjetas Almacén/Despacho
//   'almacen'    -> Aruca Almacén (tarjetas a ventas y despacho)
//   'despacho'  -> Aruca Despacho (tarjetas a ventas y almacén)
export default function LoginShell({
  modo = 'ventas',
  titulo,
  subtitulo,
  heading,
  headingSub,
  usuarioLabel = 'Usuario o correo',
  usuarioPlaceholder = 'vendedor@empresa.com',
  usuarioTipo = 'text',
  iconoUsuario = 'mail',
  botonTexto = 'Iniciar sesión',
  botonCargando = 'Iniciando sesión…',
  passkeySoportado = false,
  passkeyLoading = false,
  loading = false,
  error = '',
  usuario = '',
  onUsuario,
  password = '',
  onPassword,
  showPass = false,
  onTogglePass,
  persistente = true,
  onPersistente,
  onLogin,
  onPasskey,
  nota = '',
  children = null,
  demo = false
}) {
  const conexion = useConnectionStatus();
  const [mostrarRecuperar, setMostrarRecuperar] = useState(false);

  const autenticando = loading || passkeyLoading;
  const iconoU = iconoUsuario === 'user' ? <IconUserRound size={18} /> : <IconMail size={20} />;

  return (
    <main className={`a2-login a2-login-${modo}`}>
      <header className="a2-login-header">
        <div className="a2-warehouse-background" aria-hidden="true">
          <WarehouseArt />
        </div>
        <div className="a2-brand">
          <div className="a2-logo-container">
            <img src="/logo-aruca.png" alt="ARUCA" className="a2-logo" draggable="false" />
          </div>
          <div className="a2-brand-separator" aria-hidden="true" />
          <div className="a2-brand-text">
            <h1>{titulo}</h1>
            <p>{subtitulo}</p>
          </div>
        </div>

        {modo !== 'ventas' && (
          <div className={`a2-module-badge a2-module-badge-${modo}`} role="status" aria-label={`Estás en el módulo ${modo === 'almacen' ? 'Almacén' : 'Despacho'}`}>
            {modo === 'almacen' ? (
              <IconBoxes size={16} aria-hidden="true" />
            ) : (
              <IconTruck size={16} aria-hidden="true" />
            )}
            <span>MÓDULO {modo === 'almacen' ? 'ALMACÉN' : 'DESPACHO'}</span>
          </div>
        )}

        <div className={`a2-connection ${conexion.estado}`} role="status" title={ETIQUETA_CONEXION[conexion.estado]}>
          <span className="a2-status-dot" aria-hidden="true" />
          {conexion.etiqueta}
        </div>
        <HeaderWaves />
      </header>

      <section className="a2-login-card" aria-labelledby="a2-login-heading">
        <div className="a2-login-heading">
          <h2 id="a2-login-heading">{heading}</h2>
          <p>{headingSub}</p>
        </div>

        {passkeySoportado && (
          <button
            type="button"
            className="a2-quick-access"
            onClick={onPasskey}
            disabled={autenticando}
            aria-label="Acceso rápido"
          >
            <span className="a2-biometric-icon" aria-hidden="true">
              {passkeyLoading ? <IconLoader size={26} className="a2-spinner" /> : <IconFingerprint size={30} />}
            </span>
            <span className="a2-quick-separator" aria-hidden="true" />
            <span className="a2-quick-text">
              <strong>{passkeyLoading ? 'Verificando…' : 'Acceso rápido'}</strong>
              <small>Huella, rostro o PIN</small>
            </span>
            <IconChevronRight size={22} className="a2-quick-chevron" />
          </button>
        )}

        {passkeySoportado && (
          <div className="a2-login-divider" aria-hidden="true">
            <span />
            <p>o ingresa con tu contraseña</p>
            <span />
          </div>
        )}

        <form className="a2-login-form" onSubmit={onLogin} noValidate>
          <div className="a2-field">
            <label htmlFor="a2-username">
              <IconUserRound size={16} />
              {usuarioLabel}
            </label>
            <div className="a2-input-wrapper">
              <span className="a2-input-icon" aria-hidden="true">
                {iconoU}
              </span>
              <input
                id="a2-username"
                name="username"
                type={usuarioTipo}
                placeholder={usuarioPlaceholder}
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={usuario}
                onChange={(e) => onUsuario(e.target.value)}
                required
                autoFocus
              />
            </div>
          </div>

          <div className="a2-field">
            <label htmlFor="a2-password">
              <IconLockKeyhole size={16} />
              Contraseña
            </label>
            <div className="a2-input-wrapper a2-input-password">
              <input
                id="a2-password"
                name="password"
                type={showPass ? 'text' : 'password'}
                placeholder="••••••••"
                autoComplete="current-password"
                value={password}
                onChange={(e) => onPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="a2-password-toggle"
                onClick={onTogglePass}
                aria-label={showPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                aria-pressed={showPass}
              >
                {showPass ? <IconEye size={21} /> : <IconEyeOff size={21} />}
              </button>
            </div>
          </div>

          <div className="a2-session-options">
            <label className="a2-remember">
              <input
                type="checkbox"
                checked={persistente}
                onChange={(e) => onPersistente(e.target.checked)}
              />
              <span>Mantener sesión iniciada</span>
            </label>
            <button
              type="button"
              className="a2-recover"
              onClick={() => setMostrarRecuperar((v) => !v)}
            >
              Recuperar contraseña
            </button>
          </div>

          {mostrarRecuperar && (
            <p className="a2-recover-hint" role="note">
              Escribe a{' '}
              <a href="mailto:soporte@arucamaquinarias.com?subject=Recuperar%20contrase%C3%B1a">
                soporte@arucamaquinarias.com
              </a>{' '}
              o solicita a tu administrador el restablecimiento de tu contraseña.
            </p>
          )}

          {error && (
            <p className="a2-auth-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="a2-submit" disabled={autenticando}>
            {loading ? (
              <>
                <IconLoader size={20} className="a2-spinner" />
                {botonCargando}
              </>
            ) : (
              <>
                {botonTexto}
                <IconChevronRight size={22} />
              </>
            )}
          </button>
        </form>

        {children}

        {modo === 'ventas' && (
          <nav className="a2-module-grid" aria-label="Otros módulos">
            <Link to="/operaciones/login" className="a2-module a2-module-warehouse">
              <IconBoxes className="a2-module-icon" size={28} />
              <span className="a2-module-separator" aria-hidden="true" />
              <span className="a2-module-text">
                <strong>Almacén</strong>
                <small>Gestión de inventario y preparación</small>
              </span>
              <IconChevronRight className="a2-module-arrow" size={17} />
            </Link>
            <Link to="/despacho/login" className="a2-module a2-module-dispatch">
              <IconTruck className="a2-module-icon" size={28} />
              <span className="a2-module-separator" aria-hidden="true" />
              <span className="a2-module-text">
                <strong>Despacho</strong>
                <small>Entregas y seguimiento</small>
              </span>
              <IconChevronRight className="a2-module-arrow" size={17} />
            </Link>
          </nav>
        )}

        {modo === 'almacen' && (
          <nav className="a2-module-grid" aria-label="Otros módulos">
            <Link to="/login" className="a2-module a2-module-ventas">
              <IconShoppingBag className="a2-module-icon" size={28} />
              <span className="a2-module-separator" aria-hidden="true" />
              <span className="a2-module-text">
                <strong>Ventas</strong>
                <small>A2 Pedidos · módulo comercial</small>
              </span>
              <IconChevronRight className="a2-module-arrow" size={17} />
            </Link>
            <Link to="/despacho/login" className="a2-module a2-module-dispatch">
              <IconTruck className="a2-module-icon" size={28} />
              <span className="a2-module-separator" aria-hidden="true" />
              <span className="a2-module-text">
                <strong>Despacho</strong>
                <small>Entregas y seguimiento</small>
              </span>
              <IconChevronRight className="a2-module-arrow" size={17} />
            </Link>
          </nav>
        )}

        {modo === 'despacho' && (
          <nav className="a2-module-grid" aria-label="Otros módulos">
            <Link to="/login" className="a2-module a2-module-ventas">
              <IconShoppingBag className="a2-module-icon" size={28} />
              <span className="a2-module-separator" aria-hidden="true" />
              <span className="a2-module-text">
                <strong>Ventas</strong>
                <small>A2 Pedidos · módulo comercial</small>
              </span>
              <IconChevronRight className="a2-module-arrow" size={17} />
            </Link>
            <Link to="/operaciones/login" className="a2-module a2-module-warehouse">
              <IconBoxes className="a2-module-icon" size={28} />
              <span className="a2-module-separator" aria-hidden="true" />
              <span className="a2-module-text">
                <strong>Almacén</strong>
                <small>Gestión de inventario y preparación</small>
              </span>
              <IconChevronRight className="a2-module-arrow" size={17} />
            </Link>
          </nav>
        )}

        {nota && <p className="a2-login-note">{nota}</p>}

        {demo && (
          <div className="demo-box">
            <strong>Modo demostración (sin base de datos)</strong>
            <span>admin@empresa.com · admin123</span>
            <span>carlos@empresa.com · vendedor123</span>
          </div>
        )}
      </section>

      <FooterWaves />
    </main>
  );
}
