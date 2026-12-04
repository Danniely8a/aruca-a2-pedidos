import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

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

const nivelDias = (days) => {
  const d = Number(days || 0);
  if (d < 0) return { cls: 'ops-rx-vencido', label: `Vencida ${Math.abs(d)} d` };
  if (d <= 7) return { cls: 'ops-rx-porvencer', label: `${d} d` };
  return { cls: 'ops-rx-aldia', label: `${d} d` };
};

// Alerta de cobro por antigüedad desde la emisión:
//   21–29 días -> amarillo, 30+ días -> rojo.
const hoyISO = () => new Date().toISOString().slice(0, 10);
const antiguedadDias = (emision) => {
  if (!emision) return null;
  const d = new Date(`${String(emision).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const hoy = new Date(`${hoyISO()}T00:00:00`);
  return Math.floor((hoy - d) / 86400000);
};
const nivelCobro = (emision) => {
  const dias = antiguedadDias(emision);
  if (dias == null) return null;
  if (dias >= 30) return { nivel: 'rojo', label: `${dias} d`, dias };
  if (dias >= 21) return { nivel: 'amarillo', label: `${dias} d`, dias };
  return { nivel: 'ok', label: `${dias} d`, dias };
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

export default function Receivables() {
  const { user } = useAuth();
  const esAdmin = user?.rol === 'admin';

  const [vendedores, setVendedores] = useState([]);
  const [vendedorFiltro, setVendedorFiltro] = useState('');
  const [q, setQ] = useState('');
  const [clientes, setClientes] = useState([]);
  const [listaCargando, setListaCargando] = useState(true);
  const [listaError, setListaError] = useState('');

  const [clienteSel, setClienteSel] = useState(null);
  const [detalle, setDetalle] = useState(null);
  const [detalleCargando, setDetalleCargando] = useState(false);
  const [detalleError, setDetalleError] = useState('');

  const [estado, setEstado] = useState('todos');
  const [textoDoc, setTextoDoc] = useState('');

  // Modal de ítems del documento.
  const [docModal, setDocModal] = useState(null); // numero
  const [docItems, setDocItems] = useState(null);
  const [docCargando, setDocCargando] = useState(false);
  const [docError, setDocError] = useState('');

  const abrirDocumento = (numero) => {
    setDocModal(numero);
    setDocItems(null);
    setDocError('');
    setDocCargando(true);
    api(`/api/cuentas-por-cobrar/documento?numero=${encodeURIComponent(numero)}`)
      .then((d) => setDocItems(d))
      .catch((e) => setDocError(e.message))
      .finally(() => setDocCargando(false));
  };

  const cerrarDocumento = () => {
    setDocModal(null);
    setDocItems(null);
    setDocError('');
  };

  useEffect(() => {
    if (!esAdmin) return;
    api('/api/cuentas-por-cobrar/vendedores')
      .then((d) => setVendedores(d.items || []))
      .catch(() => {});
  }, [esAdmin]);

  const cargarClientes = useCallback(() => {
    setListaCargando(true);
    setListaError('');
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (esAdmin && vendedorFiltro) params.set('vendedor', vendedorFiltro);
    api(`/api/cuentas-por-cobrar?${params.toString()}`)
      .then((d) => setClientes(d.clients || []))
      .catch((e) => setListaError(e.message))
      .finally(() => setListaCargando(false));
  }, [q, vendedorFiltro, esAdmin]);

  useEffect(() => {
    const t = setTimeout(cargarClientes, 250);
    return () => clearTimeout(t);
  }, [cargarClientes]);

  const cargarDetalle = useCallback((codigo) => {
    if (!codigo) return;
    setDetalleCargando(true);
    setDetalleError('');
    api(`/api/cuentas-por-cobrar?client=${encodeURIComponent(codigo)}`)
      .then((d) => setDetalle(d))
      .catch((e) => setDetalleError(e.message))
      .finally(() => setDetalleCargando(false));
  }, []);

  useEffect(() => {
    if (clienteSel?.client_code) cargarDetalle(clienteSel.client_code);
  }, [clienteSel, cargarDetalle]);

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
    // Alertas por antigüedad de cobro.
    let rojo = 0;
    let amarillo = 0;
    rows.forEach((d) => {
      const nc = nivelCobro(d.emission_date);
      if (!nc) return;
      if (nc.nivel === 'rojo') rojo += 1;
      else if (nc.nivel === 'amarillo') amarillo += 1;
    });
    return {
      rows,
      total: Number(total.toFixed(2)),
      vencidos,
      porVencer,
      alertas: { rojo, amarillo }
    };
  }, [detalle, estado, textoDoc]);

  // ---------- DETALLE ----------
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
              {derivado.vencidos > 0
                ? ` · ${derivado.vencidos} vencido${derivado.vencidos === 1 ? '' : 's'}`
                : ''}
              {derivado.porVencer > 0 ? ` · ${derivado.porVencer} por vencer` : ''}
              {derivado.alertas.rojo > 0 ? (
                <span className="ops-rx-alerta-txt ops-rx-alerta-rojo">
                  {' '}
                  · {derivado.alertas.rojo} +30 d
                </span>
              ) : null}
              {derivado.alertas.amarillo > 0 ? (
                <span className="ops-rx-alerta-txt ops-rx-alerta-amarillo">
                  {' '}
                  · {derivado.alertas.amarillo} +21 d
                </span>
              ) : null}
            </p>

            {derivado.rows.length === 0 ? (
              <p className="empty">No hay movimientos con ese filtro.</p>
            ) : (
              <div className="table-wrap">
                <table className="table ops-table ops-table-stack">
                  <thead>
                    <tr>
                      <th scope="col">Emisión</th>
                      <th scope="col">Vencimiento</th>
                      <th scope="col">Días</th>
                      <th scope="col">Cobro</th>
                      <th scope="col">Nº Documento</th>
                      <th scope="col" className="right">Saldo (USD)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {derivado.rows.map((d, i) => {
                      const nd = nivelDias(d.days);
                      const nc = nivelCobro(d.emission_date);
                      return (
                        <tr
                          key={`${d.document_number}-${i}`}
                          className={
                            nc?.nivel === 'rojo'
                              ? 'ops-rx-row-rojo'
                              : nc?.nivel === 'amarillo'
                                ? 'ops-rx-row-amarillo'
                                : ''
                          }
                        >
                          <td
                            className="ops-rx-tabnum ops-rx-doc-cell"
                            data-label="Emisión"
                          >
                            {fecha(d.emission_date)}
                          </td>
                          <td className="ops-rx-tabnum" data-label="Vence">
                            {fecha(d.due_date)}
                          </td>
                          <td className={nd.cls} data-label="Días">
                            {nd.label}
                          </td>
                          <td className="ops-rx-tabnum" data-label="Cobro">
                            {nc ? (
                              <span className={`ops-rx-cobro ops-rx-cobro-${nc.nivel}`}>
                                {nc.label}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="ops-rx-tabnum" data-label="Documento">
                            <button
                              type="button"
                              className="ops-rx-docbtn"
                              onClick={() => abrirDocumento(d.document_number)}
                              title="Ver ítems del documento"
                            >
                              {d.document_number} <span aria-hidden>▸</span>
                            </button>
                          </td>
                          <td
                            className="right ops-rx-tabnum ops-rx-saldo-cell"
                            data-label="Saldo USD"
                          >
                            {moneyUsd(d.balance_usd)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={5} scope="row">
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

        {docModal && (
          <DocItemsModal
            numero={docModal}
            data={docItems}
            cargando={docCargando}
            error={docError}
            onClose={cerrarDocumento}
            onRetry={() => abrirDocumento(docModal)}
          />
        )}
      </div>
    );
  }

  // ---------- LISTA ----------
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Cuentas por Cobrar</h1>
          <p className="muted">
            {esAdmin
              ? 'Saldos pendientes de clientes (en dólares).'
              : 'Saldos pendientes de tus clientes (en dólares).'}
          </p>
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
        {esAdmin && (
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
        )}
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
                onClick={() => setClienteSel(c)}
              >
                <div className="ops-rx-cliente-info">
                  <span className="ops-rx-avatar">{c.client_name.charAt(0)}</span>
                  <div>
                    <strong>{c.client_name}</strong>
                    <span className="muted ops-small">
                      {[c.client_code, c.client_rif, esAdmin ? c.vendor_name : '']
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

// Modal con los ítems (productos) de un documento de cuentas por cobrar.
function DocItemsModal({ numero, data, cargando, error, onClose, onRetry }) {
  const items = data?.items || [];
  const total = items.reduce(
    (s, it) => s + Number(it.cantidad || 0) * Number(it.precio_usd || 0),
    0
  );
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <div
        className="ops-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Ítems del documento ${numero}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ops-modal-head">
          <div>
            <h3>Documento {numero}</h3>
            <p className="muted ops-small">
              {items.length} ítem{items.length === 1 ? '' : 's'}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>

        <div className="ops-modal-body">
          {cargando ? (
            <p className="empty">Cargando ítems…</p>
          ) : error ? (
            <div className="alert alert-error">
              {error}{' '}
              <button className="link" onClick={onRetry}>
                Reintentar
              </button>
            </div>
          ) : items.length === 0 ? (
            <p className="empty">
              Este documento no tiene ítems detallados (suele ser un saldo
              inicial o un documento sin pedido asociado).
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table ops-table">
                <thead>
                  <tr>
                    <th scope="col">Código</th>
                    <th scope="col">Producto</th>
                    <th scope="col" className="right">Cant.</th>
                    <th scope="col" className="right">Precio USD</th>
                    <th scope="col" className="right">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr key={`${it.linea}-${it.codigo}`}>
                      <td className="ops-rx-tabnum">{it.codigo}</td>
                      <td>{it.descripcion}</td>
                      <td className="right ops-rx-tabnum">{it.cantidad}</td>
                      <td className="right ops-rx-tabnum">{moneyUsd(it.precio_usd)}</td>
                      <td className="right ops-rx-tabnum">
                        {moneyUsd(Number(it.cantidad || 0) * Number(it.precio_usd || 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4} scope="row">
                      <strong>Total</strong>
                    </td>
                    <td className="right ops-rx-tabnum">
                      <strong>{moneyUsd(total)}</strong>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        <div className="ops-modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
