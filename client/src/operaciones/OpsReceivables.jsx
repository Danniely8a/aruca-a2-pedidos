import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { opsApi } from './api.js';

// ---------- utilidades ----------
const moneyUsd = (n) => {
  const v = Number(n || 0);
  const abs = Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return v < 0 ? `-$${abs}` : `$${abs}`;
};

const fecha = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '—';
  return x.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

// Semáforo de días: negativo = vencido (rojo), 0-7 por vencer (ámbar), >7 al día.
const nivelDias = (days) => {
  const d = Number(days || 0);
  if (d < 0) return { cls: 'ops-rx-vencido', label: `Vencida ${Math.abs(d)} d` };
  if (d <= 7) return { cls: 'ops-rx-porvencer', label: `${d} d` };
  return { cls: 'ops-rx-aldia', label: `${d} d` };
};

const ESTADOS = [
  { id: 'todos', label: 'Todos' },
  { id: 'vencidos', label: 'Vencidos' },
  { id: 'por_vencer', label: 'Por vencer' },
  { id: 'al_dia', label: 'Al día' }
];

function coincideEstado(doc, estado) {
  if (estado === 'todos') return true;
  const d = Number(doc.days || 0);
  if (estado === 'vencidos') return d < 0;
  if (estado === 'por_vencer') return d >= 0 && d <= 7;
  if (estado === 'al_dia') return d > 7;
  return true;
}

export default function OpsReceivables() {
  const [vendedores, setVendedores] = useState([]);
  const [vendedorFiltro, setVendedorFiltro] = useState('');
  const [q, setQ] = useState('');
  const [clientes, setClientes] = useState([]);
  const [listaCargando, setListaCargando] = useState(true);
  const [listaError, setListaError] = useState('');

  const [clienteSel, setClienteSel] = useState(null); // { client_code, client_name }
  const [detalle, setDetalle] = useState(null);
  const [detalleCargando, setDetalleCargando] = useState(false);
  const [detalleError, setDetalleError] = useState('');

  const [estado, setEstado] = useState('todos');
  const [textoDoc, setTextoDoc] = useState('');

  useEffect(() => {
    opsApi('/api/operaciones/cuentas-por-cobrar/vendedores')
      .then((d) => setVendedores(d.items || []))
      .catch(() => {});
  }, []);

  const cargarClientes = useCallback(() => {
    setListaCargando(true);
    setListaError('');
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (vendedorFiltro) params.set('vendedor', vendedorFiltro);
    opsApi(`/api/operaciones/cuentas-por-cobrar?${params.toString()}`)
      .then((d) => setClientes(d.clients || []))
      .catch((e) => setListaError(e.message))
      .finally(() => setListaCargando(false));
  }, [q, vendedorFiltro]);

  useEffect(() => {
    const t = setTimeout(cargarClientes, 250);
    return () => clearTimeout(t);
  }, [cargarClientes]);

  const abrirCliente = (c) => {
    setClienteSel(c);
    setEstado('todos');
    setTextoDoc('');
  };

  const cargarDetalle = useCallback((codigo) => {
    if (!codigo) return;
    setDetalleCargando(true);
    setDetalleError('');
    opsApi(
      `/api/operaciones/cuentas-por-cobrar?client=${encodeURIComponent(codigo)}`
    )
      .then((d) => setDetalle(d))
      .catch((e) => setDetalleError(e.message))
      .finally(() => setDetalleCargando(false));
  }, []);

  useEffect(() => {
    if (clienteSel?.client_code) cargarDetalle(clienteSel.client_code);
  }, [clienteSel, cargarDetalle]);

  // Cálculos derivados (filas filtradas y totales).
  const derivado = useMemo(() => {
    const docs = detalle?.documents || [];
    const t = textoDoc.trim().toLowerCase();
    const rows = docs.filter((doc) => {
      if (!coincideEstado(doc, estado)) return false;
      if (t && !String(doc.document_number).toLowerCase().includes(t)) return false;
      return true;
    });
    const total = rows.reduce((s, d) => s + Number(d.balance_usd || 0), 0);
    const vencidos = rows.filter((d) => Number(d.days) < 0).length;
    const porVencer = rows.filter(
      (d) => Number(d.days) >= 0 && Number(d.days) <= 7
    ).length;
    return {
      rows,
      total: Number(total.toFixed(2)),
      vencidos,
      porVencer
    };
  }, [detalle, estado, textoDoc]);

  // ---------- VISTA DETALLE ----------
  if (clienteSel) {
    const cli = detalle?.client;
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <button className="link" onClick={() => setClienteSel(null)}>
              ← Volver a la lista
            </button>
            <h1>{cli?.client_name || clienteSel.client_name}</h1>
            <p className="muted">
              {[cli?.client_rif, cli?.client_phone].filter(Boolean).join(' · ') ||
                'Sin datos de contacto'}
              {cli?.vendor_name ? ` · Vendedor: ${cli.vendor_name}` : ''}
            </p>
          </div>
        </div>

        {detalleError ? (
          <div className="alert alert-error">
            {detalleError}{' '}
            <button className="link" onClick={() => cargarDetalle(clienteSel.client_code)}>
              Reintentar
            </button>
          </div>
        ) : detalleCargando && !cli ? (
          <p className="empty">Cargando movimientos…</p>
        ) : cli ? (
          <>
            <section className="card ops-rx-summary">
              <div>
                <h2>{cli.client_name}</h2>
                <p className="muted">
                  {[cli.client_rif, cli.client_phone].filter(Boolean).join(' · ') || '—'}
                </p>
              </div>
              <div className="ops-rx-saldo">
                <strong>{moneyUsd(cli.total_amount_usd)}</strong>
                <span>
                  {cli.total_documents} documento{cli.total_documents === 1 ? '' : 's'}
                </span>
              </div>
            </section>

            <div className="chips chips-scroll ops-chips">
              {ESTADOS.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  className={`chip ${estado === e.id ? 'active' : ''}`}
                  onClick={() => setEstado(e.id)}
                >
                  {e.label}
                </button>
              ))}
            </div>

            <div className="ops-rx-search">
              <input
                className="input search"
                placeholder="Buscar por documento…"
                value={textoDoc}
                onChange={(e) => setTextoDoc(e.target.value)}
              />
            </div>

            <p className="muted ops-small">
              {derivado.rows.length} movimiento{derivado.rows.length === 1 ? '' : 's'}
              {derivado.vencidos > 0 ? ` · ${derivado.vencidos} vencido${derivado.vencidos === 1 ? '' : 's'}` : ''}
              {derivado.porVencer > 0 ? ` · ${derivado.porVencer} por vencer` : ''}
            </p>

            {derivado.rows.length === 0 ? (
              <p className="empty">No hay movimientos con ese filtro.</p>
            ) : (
              <div className="table-wrap">
                <table className="table ops-table">
                  <thead>
                    <tr>
                      <th scope="col">Emisión</th>
                      <th scope="col">Vencimiento</th>
                      <th scope="col">Días</th>
                      <th scope="col">Nº Documento</th>
                      <th scope="col" className="right">Saldo (USD)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {derivado.rows.map((d, i) => {
                      const nd = nivelDias(d.days);
                      return (
                        <tr key={`${d.document_number}-${i}`}>
                          <td className="ops-rx-tabnum">{fecha(d.emission_date)}</td>
                          <td className="ops-rx-tabnum">{fecha(d.due_date)}</td>
                          <td className={nd.cls}>{nd.label}</td>
                          <td className="ops-rx-tabnum">{d.document_number}</td>
                          <td className="right ops-rx-tabnum">
                            {moneyUsd(d.balance_usd)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4} scope="row">
                        <strong>Total</strong>
                      </td>
                      <td className="right ops-rx-tabnum">
                        <strong>{moneyUsd(derivado.total)}</strong>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </>
        ) : null}
      </div>
    );
  }

  // ---------- VISTA LISTA ----------
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Cuentas por Cobrar</h1>
          <p className="muted">Saldos pendientes de clientes (en dólares).</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-ghost" onClick={cargarClientes} disabled={listaCargando}>
            {listaCargando ? 'Actualizando…' : 'Actualizar'}
          </button>
        </div>
      </div>

      <div className="toolbar ops-toolbar">
        <input
          className="input search"
          placeholder="Buscar por cliente o código…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="input select"
          value={vendedorFiltro}
          onChange={(e) => setVendedorFiltro(e.target.value)}
        >
          <option value="">Todos los vendedores</option>
          {vendedores.map((v) => (
            <option key={v.codigo} value={v.codigo}>
              {v.nombre}
            </option>
          ))}
        </select>
      </div>

      {listaError && (
        <div className="alert alert-error">
          {listaError}{' '}
          <button className="link" onClick={cargarClientes}>
            Reintentar
          </button>
        </div>
      )}

      {listaCargando && clientes.length === 0 ? (
        <p className="empty">Cargando clientes…</p>
      ) : clientes.length === 0 ? (
        <p className="empty">No hay clientes con saldo pendiente.</p>
      ) : (
        <section className="card ops-list-card">
          <div className="card-head">
            <div>
              <h2>Clientes con saldo</h2>
              <p className="muted">
                {clientes.length} cliente{clientes.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>
          <div className="ops-rx-clientes">
            {clientes.map((c) => (
              <button
                type="button"
                key={c.client_code}
                className="ops-rx-cliente"
                onClick={() => abrirCliente(c)}
              >
                <div className="ops-rx-cliente-info">
                  <span className="ops-rx-avatar">{c.client_name.charAt(0)}</span>
                  <div>
                    <strong>{c.client_name}</strong>
                    <span className="muted ops-small">
                      {[c.client_code, c.client_rif, c.vendor_name]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                </div>
                <div className="ops-rx-cliente-saldo">
                  <strong>{moneyUsd(c.total_amount_usd)}</strong>
                  <span className="muted ops-small">
                    {c.total_documents} doc{c.total_documents === 1 ? '' : 's'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
