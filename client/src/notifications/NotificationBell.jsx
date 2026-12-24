import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from './NotificationContext.jsx';
import { NotifIcon } from './NotifIcons.jsx';

const etiquetaTipo = (t) =>
  ({
    nuevo_pedido: 'Nuevo pedido',
    pedido_preparado: 'Pedido preparado',
    pedido_despachado: 'Pedido despachado',
    pedido_entregado: 'Pedido entregado',
    incidencia: 'Incidencia',
    pedido_anulado: 'Anulado',
    prueba: 'Prueba'
  })[t] || 'Aviso';

function fechaCorta(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  const ahora = new Date();
  const mismoDia = d.toDateString() === ahora.toDateString();
  const hora = d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
  if (mismoDia) return `Hoy ${hora}`;
  const ayer = new Date(ahora);
  ayer.setDate(ahora.getDate() - 1);
  if (d.toDateString() === ayer.toDateString()) return `Ayer ${hora}`;
  return `${d.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit' })} ${hora}`;
}

// Icono SVG campana (sin emojis como icono principal).
function BellIcon({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

// Campana de notificaciones para el encabezado de los tres módulos.
export default function NotificationBell() {
  const ctx = useNotifications();
  const navigate = useNavigate();
  const wrapRef = useRef(null);

  // Cerrar al hacer clic fuera.
  useEffect(() => {
    if (!ctx?.open) return undefined;
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) ctx.cerrar();
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('touchstart', onDoc, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('touchstart', onDoc);
    };
  }, [ctx]);

  if (!ctx) return null;
  const { items, unread, open, loading, error, abrir, marcarLeida, marcarTodas } = ctx;

  const irA = async (n) => {
    if (!n.read) await marcarLeida(n.id);
    ctx.cerrar();
    const link = n.link || (n.reference_id ? `/pedidos/${n.reference_id}` : '/');
    navigate(link);
  };

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className="icon-btn notif-btn"
        onClick={abrir}
        aria-label={`Notificaciones${unread ? `, ${unread} sin leer` : ''}`}
        aria-expanded={open}
        aria-haspopup="true"
        title="Notificaciones"
      >
        <BellIcon />
        {unread > 0 && <span className="notif-badge">{unread > 99 ? '99+' : unread}</span>}
      </button>

      {open && (
        <div className="notif-panel" role="dialog" aria-label="Notificaciones">
          <div className="notif-head">
            <strong>Notificaciones</strong>
            {unread > 0 && (
              <button type="button" className="notif-readall" onClick={marcarTodas}>
                Marcar todas como leídas
              </button>
            )}
          </div>

          <div className="notif-list">
            {loading && items.length === 0 && <p className="notif-empty">Cargando…</p>}
            {error && items.length === 0 && <p className="notif-empty notif-error">{error}</p>}
            {!loading && !error && items.length === 0 && (
              <p className="notif-empty">No tienes notificaciones.</p>
            )}
            {items.map((n) => (
              <button
                type="button"
                key={n.id}
                className={`notif-item ${n.read ? 'is-read' : 'is-unread'}`}
                onClick={() => irA(n)}
              >
                <span className={`notif-icon tipo-${n.event_type}`} aria-hidden="true">
                  <NotifIcon tipo={n.event_type} size={18} />
                </span>
                <span className="notif-body">
                  <span className="notif-title-row">
                    <strong>{n.title}</strong>
                    {!n.read && <span className="notif-dot" aria-label="sin leer" />}
                  </span>
                  <span className="notif-msg">{n.message}</span>
                  <span className="notif-meta">
                    {etiquetaTipo(n.event_type)} · {fechaCorta(n.created_at)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
