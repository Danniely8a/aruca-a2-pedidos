import { useCallback, useEffect, useMemo, useState } from 'react';
import { despApi, despPost } from './api.js';
import { useDespAuth } from './DespAuthContext.jsx';
import { diaHoy, ZONAS_DISPONIBLES } from './zonas.js';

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

const money = (n, c = '$') => `${c}${Number(n || 0).toFixed(2)}`;

const TABS = [
  { id: 'todos', label: 'Todos' },
  { id: 'por_recibir', label: 'Por recibir' },
  { id: 'en_camino', label: 'En camino' },
  { id: 'entregados', label: 'Entregados' }
];

const SIN_ZONA = 'Sin zona';

export default function DespHome() {
  const { user } = useDespAuth();
  const [tab, setTab] = useState('todos');
  const [items, setItems] = useState([]);
  const [resumen, setResumen] = useState({ por_recibir: 0, en_camino: 0, entregados: 0 });
  const [zonas, setZonas] = useState([]);
  const [calendario, setCalendario] = useState([]);
  const [despachadores, setDespachadores] = useState([]);
  const [zonaFiltro, setZonaFiltro] = useState('');
  const [choferFiltro, setChoferFiltro] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accion, setAccion] = useState(null);

  // Edición del calendario.
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState([]);
  const [guardandoCal, setGuardandoCal] = useState(false);
  const [filtroInicializado, setFiltroInicializado] = useState(false);

  // Detalle / entrega.
  const [detalle, setDetalle] = useState(null); // { despacho, pedido, empresa, currency }
  const [detalleCargando, setDetalleCargando] = useState(false);
  const [entregaModal, setEntregaModal] = useState(null); // pedido
  const [receptor, setReceptor] = useState('');
  const [notaEntrega, setNotaEntrega] = useState('');
  const [entregando, setEntregando] = useState(false);

  const cargarCalendario = useCallback(() => {
    return despApi('/api/despacho/calendario')
      .then((d) => {
        const cal = d.calendario || [];
        setCalendario(cal);
        // Al abrir no se filtra por zona (se muestran todos los pedidos); el
        // día de hoy solo se resalta en el calendario.
        setFiltroInicializado(true);
      })
      .catch(() => {});
  }, [filtroInicializado]);

  const cargar = useCallback(() => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ modo: tab });
    if (choferFiltro) params.set('despachador_id', choferFiltro);
    despApi(`/api/despacho/pedidos?${params.toString()}`)
      .then((d) => setItems(d.items || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    despApi('/api/despacho/resumen')
      .then((d) => setResumen(d))
      .catch(() => {});
    despApi('/api/despacho/zonas')
      .then((d) => setZonas(d.items || []))
      .catch(() => {});
    despApi('/api/despacho/despachadores')
      .then((d) => setDespachadores(d.items || []))
      .catch(() => {});
  }, [tab, choferFiltro]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    cargarCalendario();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const diaDeZona = (zona) => {
    const z = String(zona || '').toLowerCase().trim();
    if (!z) return null;
    const match = calendario.find((c) =>
      (c.zonas || []).some((x) => String(x || '').toLowerCase() === z)
    );
    return match ? match.nombre : null;
  };

  const abrirEdicion = () => {
    setBorrador(
      calendario.map((c) => ({
        dia: c.dia,
        nombre: c.nombre,
        zonasTexto: (c.zonas || []).join(', ')
      }))
    );
    setEditando(true);
  };

  const guardarCalendario = async () => {
    setGuardandoCal(true);
    try {
      const calendarioEnvio = borrador.map((c) => ({
        dia: c.dia,
        nombre: c.nombre,
        zonas: String(c.zonasTexto || '')
          .split(',')
          .map((z) => z.trim())
          .filter(Boolean)
      }));
      const d = await despApi('/api/despacho/calendario', {
        method: 'PUT',
        body: { calendario: calendarioEnvio }
      });
      setCalendario(d.calendario || calendarioEnvio);
      setEditando(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardandoCal(false);
    }
  };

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
  const toggleTransporte = (id, actual) =>
    cambiar(
      (pid) => despPost(`/api/despacho/pedidos/${pid}/viernes`, { es_viernes: !actual }),
      id
    );
  const asignarZona = (id, zona) =>
    cambiar((pid) => despPost(`/api/despacho/pedidos/${pid}/zona`, { zona }), id);

  const abrirDetalle = useCallback((id) => {
    if (!id) return;
    setDetalle(null);
    setDetalleCargando(true);
    despApi(`/api/despacho/pedidos/${id}/detalle`)
      .then((d) => setDetalle(d))
      .catch((e) => setError(e.message))
      .finally(() => setDetalleCargando(false));
  }, []);

  // Acceso directo desde una notificación: /despacho?pedido=ID abre su detalle.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('pedido');
    if (id) {
      abrirDetalle(id);
      window.history.replaceState({}, '', '/despacho');
    }
  }, [abrirDetalle]);

  const abrirEntrega = (p) => {
    setEntregaModal(p);
    setReceptor('');
    setNotaEntrega(p.nota || '');
  };

  const confirmarEntrega = async () => {
    if (!entregaModal) return;
    setEntregando(true);
    setError('');
    try {
      await despPost(`/api/despacho/pedidos/${entregaModal.id}/entregar`, {
        receptor: receptor.trim(),
        nota: notaEntrega.trim()
      });
      setEntregaModal(null);
      cargar();
    } catch (e) {
      setError(e.message);
    } finally {
      setEntregando(false);
    }
  };

  const hoy = diaHoy();
  const esViernesHoy = new Date().getDay() === 5;

  const opcionesZona = useMemo(() => {
    const set = new Set(ZONAS_DISPONIBLES);
    calendario.forEach((c) => (c.zonas || []).forEach((x) => x && set.add(x)));
    zonas.forEach((z) => set.add(z));
    items.forEach((p) => {
      if (p.zona) set.add(p.zona);
    });
    return [...set];
  }, [calendario, zonas, items]);

  const grupos = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const filtrados = items.filter((p) => {
      if (zonaFiltro && (p.zona || SIN_ZONA) !== zonaFiltro) return false;
      if (
        q &&
        !String(p.numero).toLowerCase().includes(q) &&
        !String(p.cliente_nombre || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    const porZona = new Map();
    for (const p of filtrados) {
      const z = p.zona || SIN_ZONA;
      if (!porZona.has(z)) porZona.set(z, []);
      porZona.get(z).push(p);
    }
    const ordenDias = calendario.flatMap((c) => c.zonas || []);
    return [...porZona.entries()].sort(([a], [b]) => {
      if (a === SIN_ZONA) return 1;
      if (b === SIN_ZONA) return -1;
      const ia = ordenDias.indexOf(a);
      const ib = ordenDias.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [items, zonaFiltro, busqueda, calendario]);

  const imprimirHojaRuta = () => window.print();

  return (
    <div className="page">
      <div className="page-head no-print">
        <div>
          <h1>Entregas</h1>
          <p className="muted">
            {user?.nombre ? `${user.nombre} · ` : ''}Recibe pedidos validados y registra la entrega.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-ghost" onClick={imprimirHojaRuta}>
            Imprimir hoja de ruta
          </button>
          <button className="btn btn-ghost" onClick={cargar} disabled={loading}>
            {loading ? 'Actualizando…' : 'Actualizar'}
          </button>
        </div>
      </div>

      {/* Encabezado solo para impresión */}
      <div className="print-only desp-print-head">
        <h1>Hoja de ruta · Despacho</h1>
        <p>{new Date().toLocaleDateString('es-VE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</p>
      </div>

      <div className="cards dashboard-stats no-print">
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

      {/* Calendario semanal */}
      <div className="desp-cal-head no-print">
        <span className="desp-cal-title">Calendario de transporte</span>
        {!editando ? (
          <button type="button" className="link" onClick={abrirEdicion}>
            Editar días
          </button>
        ) : (
          <div className="desp-cal-edit-actions">
            <button type="button" className="link" onClick={() => setEditando(false)} disabled={guardandoCal}>
              Cancelar
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={guardarCalendario} disabled={guardandoCal}>
              {guardandoCal ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        )}
      </div>

      {editando ? (
        <div className="desp-calendario desp-calendario-edit no-print">
          {borrador.map((c, idx) => (
            <div className="desp-dia desp-dia-edit" key={c.dia}>
              <span className="desp-dia-nombre">{c.nombre}</span>
              <input
                className="input"
                value={c.zonasTexto}
                onChange={(e) =>
                  setBorrador((b) =>
                    b.map((x, i) => (i === idx ? { ...x, zonasTexto: e.target.value } : x))
                  )
                }
                placeholder="Zonas (separadas por coma)"
                aria-label={`Zonas del ${c.nombre}`}
              />
            </div>
          ))}
          <p className="muted ops-small desp-edit-hint">
            Separa varias zonas con coma, por ejemplo: «Guarenas-Guatire, Mariches».
          </p>
        </div>
      ) : (
        <div className="desp-calendario no-print">
          {calendario.map((c) => {
            const activo = Number(c.dia) === hoy;
            const zonasDia = c.zonas || [];
            const n = items.filter((p) => zonasDia.includes(p.zona)).length;
            const filtrado = zonasDia.length === 1 && zonaFiltro === zonasDia[0];
            return (
              <button
                key={c.dia}
                type="button"
                className={`desp-dia ${activo ? 'is-hoy' : ''} ${filtrado ? 'is-activo' : ''}`}
                onClick={() =>
                  setZonaFiltro(zonasDia.length === 1 ? (filtrado ? '' : zonasDia[0]) : '')
                }
                title={zonasDia.join(' · ')}
              >
                <span className="desp-dia-nombre">{c.nombre}</span>
                <span className="desp-dia-zona">{zonasDia.join(' · ') || 'Sin zona'}</span>
                {n > 0 && <span className="desp-dia-count">{n}</span>}
              </button>
            );
          })}
        </div>
      )}

      <div className="toolbar ops-toolbar no-print">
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
        <input
          className="input search"
          placeholder="Buscar Nº o cliente…"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        <select
          className="input select"
          value={zonaFiltro}
          onChange={(e) => setZonaFiltro(e.target.value)}
          aria-label="Filtrar por zona"
        >
          <option value="">Todas las zonas</option>
          {opcionesZona.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
          <option value={SIN_ZONA}>{SIN_ZONA}</option>
        </select>
        <select
          className="input select"
          value={choferFiltro}
          onChange={(e) => setChoferFiltro(e.target.value)}
          aria-label="Filtrar por chofer"
        >
          <option value="">Todos los choferes</option>
          {despachadores.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </div>

      {error && <div className="alert alert-error no-print">{error}</div>}

      {loading && items.length === 0 ? (
        <p className="empty">Cargando pedidos…</p>
      ) : items.length === 0 ? (
        <p className="empty">No hay pedidos en esta bandeja.</p>
      ) : grupos.length === 0 ? (
        <p className="empty">No hay pedidos con ese filtro.</p>
      ) : (
        grupos.map(([zona, pedidos]) => (
          <section className="desp-grupo" key={zona}>
            <div className="desp-grupo-head">
              <h2>
                <span className="desp-grupo-dot" /> {zona}
                {diaDeZona(zona) && <span className="desp-grupo-dia">{diaDeZona(zona)}</span>}
              </h2>
              <span className="tag">
                {pedidos.length} pedido{pedidos.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="desp-lista">
              {pedidos.map((p) => (
                <article key={p.id} className={`desp-card ${p.es_viernes ? 'is-viernes' : ''} ${p.fase}`}>
                  <div className="desp-card-top">
                    <button type="button" className="desp-ver" onClick={() => abrirDetalle(p.id)}>
                      <strong className="desp-num">{p.numero} ▸</strong>
                      <span className="muted ops-small">{p.cliente_nombre || 'Cliente'}</span>
                    </button>
                    <div className="desp-tags no-print">
                      {p.es_viernes && <span className="tag tag-aprobado">Transporte</span>}
                      {p.fase === 'en_camino' && <span className="tag tag-transito">En camino</span>}
                      {p.fase === 'entregado' && <span className="tag">Entregado</span>}
                    </div>
                  </div>

                  {p.cliente_direccion && (
                    <p className="desp-direccion">
                      <span aria-hidden>📍</span> {p.cliente_direccion}
                    </p>
                  )}

                  <div className="desp-meta">
                    <span>Validado: {formatFecha(p.validado_en)}</span>
                    {p.recibido_en && <span>Recibido: {formatFecha(p.recibido_en)}</span>}
                    {p.entregado_en && <span>Entregado: {formatFecha(p.entregado_en)}</span>}
                    {p.despachador_nombre && <span>Despacha: {p.despachador_nombre}</span>}
                    {p.vendedor_nombre && <span>Vendedor: {p.vendedor_nombre}</span>}
                  </div>

                  <div className="desp-zona-row no-print">
                    <label className="desp-zona-label">
                      <span>Zona</span>
                      <select
                        className="input select"
                        value={p.zona || ''}
                        disabled={accion === p.id}
                        onChange={(e) => asignarZona(p.id, e.target.value)}
                      >
                        <option value="">Sin zona</option>
                        {opcionesZona.map((z) => (
                          <option key={z} value={z}>
                            {z}
                          </option>
                        ))}
                        {p.zona && !opcionesZona.includes(p.zona) && <option value={p.zona}>{p.zona}</option>}
                      </select>
                    </label>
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

                  <div className="desp-actions no-print">
                    <button
                      type="button"
                      className={`btn btn-sm ${p.es_viernes ? 'btn-primary' : 'btn-ghost'}`}
                      disabled={accion === p.id}
                      onClick={() => toggleTransporte(p.id, p.es_viernes)}
                      title="Marcar como transporte"
                    >
                      {p.es_viernes ? 'Transporte ✓' : 'Transporte'}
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
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => abrirEntrega(p)}>
                        Marcar entregado
                      </button>
                    )}

                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => abrirDetalle(p.id)}>
                      Ver detalle
                    </button>

                    {p.fase === 'entregado' && p.despachador_nombre && (
                      <span className="muted ops-small">Entregado por {p.despachador_nombre}</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))
      )}

      {/* Modal de detalle del pedido */}
      {detalleCargando && <p className="empty no-print">Cargando detalle…</p>}
      {detalle && (
        <DetalleModal data={detalle} onClose={() => setDetalle(null)} />
      )}

      {/* Modal de entrega (confirmación + receptor/nota) */}
      {entregaModal && (
        <div className="ops-modal-backdrop" onClick={() => setEntregaModal(null)}>
          <div className="ops-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="ops-modal-head">
              <div>
                <h3>Confirmar entrega</h3>
                <p className="muted ops-small">Pedido {entregaModal.numero}</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setEntregaModal(null)} aria-label="Cerrar">
                ✕
              </button>
            </div>
            <div className="ops-modal-body">
              <label className="field">
                <span>¿Quién recibe? (opcional)</span>
                <input
                  className="input"
                  value={receptor}
                  onChange={(e) => setReceptor(e.target.value)}
                  placeholder="Nombre de quien recibe"
                />
              </label>
              <label className="field">
                <span>Observación de entrega (opcional)</span>
                <input
                  className="input"
                  value={notaEntrega}
                  onChange={(e) => setNotaEntrega(e.target.value)}
                  placeholder="Ej. entregado en portón, sin novedad…"
                />
              </label>
              <p className="muted ops-small">
                Al confirmar, el pedido queda marcado como entregado con la hora actual.
              </p>
            </div>
            <div className="ops-modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setEntregaModal(null)}>
                Cancelar
              </button>
              <button type="button" className="btn btn-primary" onClick={confirmarEntrega} disabled={entregando}>
                {entregando ? 'Guardando…' : 'Confirmar entrega'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Modal con el detalle completo del pedido (para el chofer).
function DetalleModal({ data, onClose }) {
  const { despacho, pedido, empresa, currency } = data;
  const detalles = pedido?.detalles || [];
  const total = pedido?.total != null ? Number(pedido.total) : null;
  return (
    <div className="ops-modal-backdrop" onClick={onClose}>
      <div className="ops-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="ops-modal-head">
          <div>
            <h3>Pedido {despacho?.numero}</h3>
            <p className="muted ops-small">
              {despacho?.cliente_nombre}
              {despacho?.zona ? ` · ${despacho.zona}` : ''}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <div className="ops-modal-body">
          {despacho?.cliente_direccion && (
            <p className="desp-direccion">
              <span aria-hidden>📍</span> {despacho.cliente_direccion}
            </p>
          )}
          <div className="desp-detalle-tiempos ops-small">
            <span>Validado: {formatFecha(despacho?.validado_en)}</span>
            {despacho?.recibido_en && <span>Recibido: {formatFecha(despacho.recibido_en)}</span>}
            {despacho?.entregado_en && <span>Entregado: {formatFecha(despacho.entregado_en)}</span>}
            {despacho?.despachador_nombre && <span>Despacha: {despacho.despachador_nombre}</span>}
          </div>
          {despacho?.receptor && (
            <p className="ops-small">Recibió: <strong>{despacho.receptor}</strong></p>
          )}
          {despacho?.nota_entrega && (
            <p className="ops-small">Observación: {despacho.nota_entrega}</p>
          )}

          {detalles.length === 0 ? (
            <p className="empty">No se pudieron cargar los productos del pedido.</p>
          ) : (
            <div className="table-wrap">
              <table className="table ops-table">
                <thead>
                  <tr>
                    <th scope="col">Código</th>
                    <th scope="col">Producto</th>
                    <th scope="col" className="right">Cant.</th>
                    <th scope="col" className="right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {detalles.map((d, i) => (
                    <tr key={d.id ?? d.linea ?? i}>
                      <td className="ops-rx-tabnum">{d.producto?.codigo || d.codigo}</td>
                      <td>{d.producto?.descripcion || d.descripcion}</td>
                      <td className="right ops-rx-tabnum">{Number(d.cantidad)}</td>
                      <td className="right ops-rx-tabnum">{money(d.subtotal, currency)}</td>
                    </tr>
                  ))}
                </tbody>
                {total != null && (
                  <tfoot>
                    <tr>
                      <td colSpan={3} scope="row">
                        <strong>Total</strong>
                      </td>
                      <td className="right ops-rx-tabnum">
                        <strong>{money(total, currency)}</strong>
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          {empresa?.nombre && <p className="muted ops-small">{empresa.nombre}</p>}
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
