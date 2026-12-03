import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useCart } from '../context/CartContext.jsx';
import { EstadoTag } from './Dashboard.jsx';

// Los pedidos creados después de esta marca se resaltan como "nuevos" para el
// vendedor. Se guarda por usuario en el navegador y se actualiza al entrar.
const marcaVistos = (userId) => {
  try {
    const raw = localStorage.getItem(`a2:vistos:${userId}`);
    return raw ? Number(raw) : 0;
  } catch {
    return 0;
  }
};

const guardarVistos = (userId, ts) => {
  try {
    localStorage.setItem(`a2:vistos:${userId}`, String(ts));
  } catch {
    /* almacenamiento no disponible */
  }
};

function HistoryBlock({ titulo, items, currency, navigate, mask, nuevos }) {
  if (!items.length) return null;
  const money = (n) =>
    `${currency}${Number(mask ? 0 : n || 0).toFixed(2)}`;
  const fecha = (f) =>
    new Date(f).toLocaleString('es-VE', {
      dateStyle: 'medium',
      timeStyle: 'short'
    });

  return (
    <section className="card history-section">
      <div className="card-head">
        <div>
          <h2>{titulo}</h2>
          <p className="muted">
            {items.length} documento{items.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      <div className="table-wrap history-desktop">
        <table className="table">
          <thead>
            <tr>
              <th>Número</th>
              <th>Fecha</th>
              <th>Vendedor</th>
              <th>Estado</th>
              <th className="right">Total</th>
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr
                key={p.id}
                className={`row-click ${nuevos.has(p.id) ? 'is-nuevo' : ''}`}
                onClick={() => navigate(`/pedidos/${p.id}`)}
              >
                <td>
                  <strong>{p.numero}</strong>
                  {nuevos.has(p.id) && <span className="tag tag-nuevo">NUEVO</span>}
                </td>
                <td>{fecha(p.fecha)}</td>
                <td>{p.vendedor?.nombre}</td>
                <td>
                  <EstadoTag estado={p.estado} />
                </td>
                <td className="right">
                  <strong>{money(p.total)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="history-mobile">
        {items.map((p) => (
          <button
            type="button"
            className={`history-card ${nuevos.has(p.id) ? 'is-nuevo' : ''}`}
            key={p.id}
            onClick={() => navigate(`/pedidos/${p.id}`)}
          >
            <div className="history-card-top">
              <strong>{p.numero}</strong>
              <div className="history-card-tags">
                {nuevos.has(p.id) && <span className="tag tag-nuevo">NUEVO</span>}
                <EstadoTag estado={p.estado} />
              </div>
            </div>
            <div className="history-card-meta">
              <span>{fecha(p.fecha)}</span>
              <span>{p.vendedor?.nombre}</span>
            </div>
            <div className="history-card-foot">
              <span className="tag">{titulo.slice(0, -1)}</span>
              <strong>{money(p.total)}</strong>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

export default function OrderHistory() {
  const { user } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState('');
  const [tipo, setTipo] = useState('');
  const [todos, setTodos] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [estados, setEstados] = useState([]);
  const [nuevos, setNuevos] = useState(() => new Set());

  useEffect(() => {
    api('/api/estados')
      .then((d) => setEstados(d.items || []))
      .catch(() => {});
  }, []);

  // Pedidos con fecha posterior a la última visita se marcan como nuevos.
  useEffect(() => {
    if (!items.length || !user?.id) return;
    const marca = marcaVistos(user.id);
    const set = new Set();
    let maximo = marca;
    for (const p of items) {
      const ts = p.fecha ? new Date(p.fecha).getTime() : 0;
      if (ts > marca) set.add(p.id);
      if (ts > maximo) maximo = ts;
    }
    setNuevos(set);
    if (maximo > marca) guardarVistos(user.id, maximo);
  }, [items, user?.id]);

  useEffect(() => {
    let cancel = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (estado) params.set('estado', estado);
    if (tipo) params.set('tipo', tipo);
    if (todos && user.rol === 'admin') params.set('todos', '1');
    const t = setTimeout(() => {
      api(`/api/pedidos?${params.toString()}`)
        .then((d) => !cancel && setItems(d.items || []))
        .catch((e) => !cancel && setError(e.message))
        .finally(() => !cancel && setLoading(false));
    }, 220);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [q, estado, tipo, todos, user]);

  const pedidos = items.filter((p) => Number(p.tipo) === 10);
  const presupuestos = items.filter((p) => Number(p.tipo) === 9);
  const ocultarPrecios = cart.preciosCero && user.rol !== 'admin';

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Historial de documentos</h1>
          <p className="muted">Pedidos y presupuestos montados desde la web</p>
        </div>
      </div>

      <div className="toolbar">
        <input
          className="input search"
          placeholder="Buscar por número o cliente…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="input select"
          value={tipo}
          onChange={(e) => setTipo(e.target.value)}
        >
          <option value="">Pedidos y presupuestos</option>
          <option value="10">Pedidos</option>
          <option value="9">Presupuestos</option>
        </select>
        <select
          className="input select"
          value={estado}
          onChange={(e) => setEstado(e.target.value)}
        >
          <option value="">Todos los estados</option>
          {estados.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
        {user.rol === 'admin' && (
          <label className="check">
            <input
              type="checkbox"
              checked={todos}
              onChange={(e) => setTodos(e.target.checked)}
            />
            Ver documentos de todos los vendedores
          </label>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading && <p className="empty">Cargando documentos…</p>}
      {!loading && items.length === 0 && (
        <p className="empty">No hay documentos con esos filtros.</p>
      )}

      {!loading && items.length > 0 && (
        <>
          {(tipo === '' || tipo === '10') && (
            <HistoryBlock
              titulo="Pedidos"
              items={pedidos}
              currency={cart.currency}
              navigate={navigate}
              mask={ocultarPrecios}
              nuevos={nuevos}
            />
          )}
          {(tipo === '' || tipo === '9') && (
            <HistoryBlock
              titulo="Presupuestos"
              items={presupuestos}
              currency={cart.currency}
              navigate={navigate}
              mask={ocultarPrecios}
              nuevos={nuevos}
            />
          )}
        </>
      )}
    </div>
  );
}
