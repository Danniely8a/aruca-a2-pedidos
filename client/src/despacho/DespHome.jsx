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

const TABS = [
  { id: 'por_recibir', label: 'Por recibir' },
  { id: 'en_camino', label: 'En camino' },
  { id: 'entregados', label: 'Entregados' }
];

const SIN_ZONA = 'Sin zona';

export default function DespHome() {
  const { user } = useDespAuth();
  const [tab, setTab] = useState('por_recibir');
  const [items, setItems] = useState([]);
  const [resumen, setResumen] = useState({ por_recibir: 0, en_camino: 0, entregados: 0 });
  const [zonas, setZonas] = useState([]);
  const [calendario, setCalendario] = useState([]);
  const [zonaFiltro, setZonaFiltro] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accion, setAccion] = useState(null);
  // Edición del calendario (mover zona a otro día).
  const [editando, setEditando] = useState(false);
  const [borrador, setBorrador] = useState([]);
  const [guardandoCal, setGuardandoCal] = useState(false);
  const [filtroInicializado, setFiltroInicializado] = useState(false);

  const cargarCalendario = useCallback(
    () =>
      despApi('/api/despacho/calendario')
        .then((d) => {
          const cal = d.calendario || [];
          setCalendario(cal);
          // Al abrir: filtrar por la zona del día de hoy.
          if (!filtroInicializado) {
            const hoyDia = diaHoy();
            const delDia = cal.find((c) => Number(c.dia) === hoyDia);
            if (delDia?.zona) setZonaFiltro(delDia.zona);
            setFiltroInicializado(true);
          }
        })
        .catch(() => {}),
    [filtroInicializado]
  );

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
    despApi('/api/despacho/zonas')
      .then((d) => setZonas(d.items || []))
      .catch(() => {});
  }, [tab]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    cargarCalendario();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nombre del día que corresponde a una zona según el calendario.
  const diaDeZona = (zona) => {
    const z = String(zona || '').toLowerCase().trim();
    const match = calendario.find((c) => String(c.zona || '').toLowerCase() === z);
    return match ? match.nombre : null;
  };

  const abrirEdicion = () => {
    setBorrador(calendario.map((c) => ({ ...c })));
    setEditando(true);
  };

  const guardarCalendario = async () => {
    setGuardandoCal(true);
    try {
      const d = await despApi('/api/despacho/calendario', {
        method: 'PUT',
        body: { calendario: borrador }
      });
      setCalendario(d.calendario || borrador);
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
  const entregar = (id) =>
    cambiar((pid) => despPost(`/api/despacho/pedidos/${pid}/entregar`, {}), id);
  const toggleTransporte = (id, actual) =>
    cambiar(
      (pid) => despPost(`/api/despacho/pedidos/${pid}/viernes`, { es_viernes: !actual }),
      id
    );
  const asignarZona = (id, zona) =>
    cambiar((pid) => despPost(`/api/despacho/pedidos/${pid}/zona`, { zona }), id);

  const hoy = diaHoy();
  const esViernesHoy = new Date().getDay() === 5;

  // Opciones del selector: zonas del calendario + cualquier zona ya
  // asignada que no esté en la lista (para no perderla).
  const opcionesZona = useMemo(() => {
    // Zonas fijas disponibles + las del calendario guardado + las ya usadas.
    const set = new Set(ZONAS_DISPONIBLES);
    calendario.forEach((c) => c.zona && set.add(c.zona));
    zonas.forEach((z) => set.add(z));
    items.forEach((p) => {
      if (p.zona) set.add(p.zona);
    });
    return [...set];
  }, [calendario, zonas, items]);

  // Agrupación por día de la semana (calendario de transporte).
  // Los pedidos se ubican en el día que corresponde a su zona.
  const grupos = useMemo(() => {
    const filtrados = zonaFiltro
      ? items.filter((p) => (p.zona || SIN_ZONA) === zonaFiltro)
      : items;
    const porZona = new Map();
    for (const p of filtrados) {
      const z = p.zona || SIN_ZONA;
      if (!porZona.has(z)) porZona.set(z, []);
      porZona.get(z).push(p);
    }
    // Orden: días del calendario (lunes→viernes) y al final lo que no tiene
    // zona asignada.
    const ordenDias = calendario.map((c) => c.zona);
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
  }, [items, zonaFiltro, calendario]);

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

      <div className="toolbar ops-toolbar">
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
        <select
          className="input select"
          value={zonaFiltro}
          onChange={(e) => setZonaFiltro(e.target.value)}
        >
          <option value="">Todas las zonas</option>
          {opcionesZona.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
          <option value={SIN_ZONA}>{SIN_ZONA}</option>
        </select>
      </div>

      {/* Calendario semanal: qué zona va cada día */}
      <div className="desp-cal-head">
        <span className="desp-cal-title">Calendario de transporte</span>
        {!editando ? (
          <button type="button" className="link" onClick={abrirEdicion}>
            Editar días
          </button>
        ) : (
          <div className="desp-cal-edit-actions">
            <button
              type="button"
              className="link"
              onClick={() => setEditando(false)}
              disabled={guardandoCal}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={guardarCalendario}
              disabled={guardandoCal}
            >
              {guardandoCal ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        )}
      </div>

      {editando ? (
        <div className="desp-calendario desp-calendario-edit">
          {borrador.map((c, idx) => (
            <div className="desp-dia desp-dia-edit" key={c.dia}>
              <span className="desp-dia-nombre">{c.nombre}</span>
              <input
                className="input"
                value={c.zona}
                onChange={(e) =>
                  setBorrador((b) =>
                    b.map((x, i) => (i === idx ? { ...x, zona: e.target.value } : x))
                  )
                }
                placeholder="Zona"
                aria-label={`Zona del ${c.nombre}`}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="desp-calendario">
          {calendario.map((c) => {
            const activo = Number(c.dia) === hoy;
            const n = items.filter((p) => p.zona === c.zona).length;
            return (
              <button
                key={c.dia}
                type="button"
                className={`desp-dia ${activo ? 'is-hoy' : ''} ${
                  zonaFiltro === c.zona ? 'is-activo' : ''
                }`}
                onClick={() => setZonaFiltro(zonaFiltro === c.zona ? '' : c.zona)}
                title={`Ver pedidos de ${c.zona}`}
              >
                <span className="desp-dia-nombre">{c.nombre}</span>
                <span className="desp-dia-zona">{c.zona}</span>
                {n > 0 && <span className="desp-dia-count">{n}</span>}
              </button>
            );
          })}
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}

      {loading && items.length === 0 ? (
        <p className="empty">Cargando pedidos…</p>
      ) : items.length === 0 ? (
        <p className="empty">No hay pedidos en esta bandeja.</p>
      ) : grupos.length === 0 ? (
        <p className="empty">No hay pedidos en la zona seleccionada.</p>
      ) : (
        grupos.map(([zona, pedidos]) => (
          <section className="desp-grupo" key={zona}>
            <div className="desp-grupo-head">
              <h2>
                <span className="desp-grupo-dot" /> {zona}
                {diaDeZona(zona) && (
                  <span className="desp-grupo-dia">{diaDeZona(zona)}</span>
                )}
              </h2>
              <span className="tag">
                {pedidos.length} pedido{pedidos.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="desp-lista">
              {pedidos.map((p) => (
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
                    {p.despachador_nombre && <span>Despacha: {p.despachador_nombre}</span>}
                    {p.vendedor_nombre && <span>Vendedor: {p.vendedor_nombre}</span>}
                  </div>

                  <div className="desp-zona-row">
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
                        {p.zona && !opcionesZona.includes(p.zona) && (
                          <option value={p.zona}>{p.zona}</option>
                        )}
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

                  <div className="desp-actions">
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
                      <span className="muted ops-small">
                        Entregado por {p.despachador_nombre}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
