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
  const [data, setData] = useState({ porDespachador: [], porZona: [], total: 0 });
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [zona, setZona] = useState('');
  const [zonas, setZonas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    despApi('/api/despacho/zonas')
      .then((d) => setZonas(d.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (desde) params.set('desde', desde);
    if (hasta) params.set('hasta', hasta);
    if (zona) params.set('zona', zona);
    despApi(`/api/despacho/reporte?${params.toString()}`)
      .then((d) => setData(d))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [desde, hasta, zona]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Reportes de despacho</h1>
          <p className="muted">Entregas y tiempos por despachador y por zona.</p>
        </div>
      </div>

      <div className="toolbar ops-toolbar">
        <label className="field">
          <span>Desde</span>
          <input className="input" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label className="field">
          <span>Hasta</span>
          <input className="input" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        <label className="field">
          <span>Zona</span>
          <select className="input select" value={zona} onChange={(e) => setZona(e.target.value)}>
            <option value="">Todas</option>
            {zonas.map((z) => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card stat" style={{ marginBottom: 16 }}>
        <span>Entregas en el período</span>
        <strong>{data.total ?? 0}</strong>
      </div>

      <section className="card ops-list-card">
        <div className="card-head">
          <h2>Por despachador</h2>
        </div>
        {loading ? (
          <p className="empty">Cargando…</p>
        ) : (data.porDespachador || []).length === 0 ? (
          <p className="empty">Sin entregas en el período.</p>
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
                {data.porDespachador.map((r) => (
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
      </section>

      <section className="card ops-list-card">
        <div className="card-head">
          <h2>Por zona</h2>
        </div>
        {loading ? (
          <p className="empty">Cargando…</p>
        ) : (data.porZona || []).length === 0 ? (
          <p className="empty">Sin entregas en el período.</p>
        ) : (
          <div className="table-wrap">
            <table className="table ops-table ops-table-stack">
              <thead>
                <tr>
                  <th scope="col">Zona</th>
                  <th scope="col" className="right">Entregados</th>
                  <th scope="col" className="right">Total prom.</th>
                </tr>
              </thead>
              <tbody>
                {data.porZona.map((r) => (
                  <tr key={r.zona}>
                    <td data-label="Zona">
                      <strong>{r.zona}</strong>
                    </td>
                    <td className="right" data-label="Entregados">{r.entregados}</td>
                    <td className="right" data-label="Total">
                      <strong>{dur(r.total_prom)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
