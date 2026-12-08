import { useEffect, useState } from 'react';
import { despApi } from './api.js';

const dur = (seg) => {
  if (seg == null) return '—';
  const s = Number(seg);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
};

export default function DespReports() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    despApi('/api/despacho/reporte')
      .then((d) => setItems(d.items || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Reportes de despacho</h1>
          <p className="muted">Tiempos promedio de entrega por despachador.</p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <p className="empty">Cargando…</p>
      ) : items.length === 0 ? (
        <p className="empty">Aún no hay entregas registradas.</p>
      ) : (
        <div className="table-wrap">
          <table className="table ops-table ops-table-stack">
            <thead>
              <tr>
                <th scope="col">Despachador</th>
                <th scope="col" className="right">Entregados</th>
                <th scope="col" className="right">Espera prom.</th>
                <th scope="col" className="right">Entrega prom.</th>
                <th scope="col" className="right">Total prom.</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.despachador_id || r.despachador}>
                  <td data-label="Despachador">
                    <strong>{r.despachador || 'Sin asignar'}</strong>
                  </td>
                  <td className="right" data-label="Entregados">{r.entregados}</td>
                  <td className="right" data-label="Espera">{dur(r.espera_prom)}</td>
                  <td className="right" data-label="Entrega">{dur(r.entrega_prom)}</td>
                  <td className="right" data-label="Total">
                    <strong>{dur(r.total_prom)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
