import { useCallback, useEffect, useState } from 'react';
import { despApi, despPost } from './api.js';
import { useDespAuth } from './DespAuthContext.jsx';

const formatFecha = (v) => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const dur = (seg) => {
  if (seg == null) return '—';
  const s = Number(seg);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
};

const TABS = [
  { id: 'por_recibir', label: 'Por recibir' },
  { id: 'en_camino', label: 'En camino' },
  { id: 'entregados', label: 'Entregados' }
];

export default function DespHome() {
  const { user } = useDespAuth();
  const [tab, setTab] = useState('por_recibir');
  const [items, setItems] = useState([]);
  const [resumen, setResumen] = useState({ por_recibir: 0, en_camino: 0, entregados: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accion, setAccion] = useState(null);

  const cargar = useCallback(() => {
    setLoading(true);
    setError('');
    despApi(`/api/despacho/pedidos?modo=${tab}`)
      .then((d) => setItems(d.items || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    despApi('/api/despacho/resumen')
      .then((d) => setResumen(d))
      .catch(() => {});
  }, [tab]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const cambiar = async (fn, id) => {
    setAccion(id);
    setError('');
    try {
      await fn(id);
      cargar();
    } catch (e) {
      setError(e.message);
    } finally {
      setAccion(null);
    }
  };

  const recibir = (id, esViernes) =>
    cambiar(
      (pid) => despPost(`/api/despacho/pedidos/${pid}/recibir`, { es_viernes: esViernes }),
      id
    );
  const entregar = (id) =>
    cambiar((pid) => despPost(`/api/despacho/pedidos/${pid}/entregar`, {}), id);
  const toggleViernes = (id, actual) =>
    cambiar(
      (pid) => despPost(`/api/despacho/pedidos/${pid}/viernes`, { es_viernes: !actual }),
      id
    );

  const esViernesHoy = new Date().getDay() === 5;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Entregas</h1>
          <p className="muted">
            {user?.nombre ? `${user.nombre} · ` : ''}Recibe pedidos validados y registra la entrega.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-ghost" onClick={cargar} disabled={loading}>
            {loading ? 'Actualizando…' : 'Actualizar'}
          </button>
        </div>
      </div>

      {esViernesHoy && (
        <div className="alert alert-info">
          Hoy es viernes: recuerda marcar los pedidos como <strong>transporte del viernes</strong>.
        </div>
      )}

      <div className="cards dashboard-stats">
        <div className="card stat stat-card">
          <span className="stat-icon stat-icon-amber">PR</span>
          <div>
            <span>Por recibir</span>
            <strong>{resumen.por_recibir}</strong>
          </div>
        </div>
        <div className="card stat stat-card">
          <span className="stat-icon stat-icon-violet">EC</span>
          <div>
            <span>En camino</span>
            <strong>{resumen.en_camino}</strong>
          </div>
        </div>
        <div className="card stat stat-card">
          <span className="stat-icon stat-icon-green">EN</span>
          <div>
            <span>Entregados</span>
            <strong>{resumen.entregados}</strong>
          </div>
        </div>
      </div>

      <div className="chips chips-scroll ops-chips">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`chip ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {resumen[t.id] != null ? ` (${resumen[t.id]})` : ''}
          </button>
        ))}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading && items.length === 0 ? (
        <p className="empty">Cargando pedidos…</p>
      ) : items.length === 0 ? (
        <p className="empty">No hay pedidos en esta bandeja.</p>
      ) : (
        <div className="desp-lista">
          {items.map((p) => (
            <article
              key={p.id}
              className={`desp-card ${p.es_viernes ? 'is-viernes' : ''} ${p.fase}`}
            >
              <div className="desp-card-top">
                <div>
                  <strong className="desp-num">{p.numero}</strong>
                  <span className="muted ops-small">{p.cliente_nombre || 'Cliente'}</span>
                </div>
                <div className="desp-tags">
                  {p.es_viernes && <span className="tag tag-aprobado">Viernes</span>}
                  {p.fase === 'en_camino' && <span className="tag tag-transito">En camino</span>}
                  {p.fase === 'entregado' && <span className="tag">Entregado</span>}
                </div>
              </div>

              <div className="desp-meta">
                <span>Validado: {formatFecha(p.validado_en)}</span>
                {p.despachador_nombre && <span>Despacha: {p.despachador_nombre}</span>}
                {p.vendedor_nombre && <span>Vendedor: {p.vendedor_nombre}</span>}
              </div>

              {(p.recibido_en || p.entregado_en) && (
                <div className="desp-tiempos">
                  <div>
                    <span>Espera</span>
                    <strong>{dur(p.espera_segundos)}</strong>
                  </div>
                  <div>
                    <span>Entrega</span>
                    <strong>{dur(p.entrega_segundos)}</strong>
                  </div>
                  <div>
                    <span>Total</span>
                    <strong>{dur(p.total_segundos)}</strong>
                  </div>
                </div>
              )}

              <div className="desp-actions">
                <button
                  type="button"
                  className={`btn btn-sm ${p.es_viernes ? 'btn-primary' : 'btn-ghost'}`}
                  disabled={accion === p.id}
                  onClick={() => toggleViernes(p.id, p.es_viernes)}
                  title="Transporte del viernes"
                >
                  {p.es_viernes ? 'Viernes ✓' : 'Viernes'}
                </button>

                {p.fase === 'por_recibir' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={accion === p.id}
                    onClick={() => recibir(p.id, esViernesHoy)}
                  >
                    {accion === p.id ? 'Recibiendo…' : 'Recibir pedido'}
                  </button>
                )}

                {p.fase === 'en_camino' && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={accion === p.id}
                    onClick={() => entregar(p.id)}
                  >
                    {accion === p.id ? 'Guardando…' : 'Marcar entregado'}
                  </button>
                )}

                {p.fase === 'entregado' && p.despachador_nombre && (
                  <span className="muted ops-small">Entregado por {p.despachador_nombre}</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

