import { useState } from 'react';

const ymdLocal = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;

/**
 * Corte de turno: pedidos separados en 7am–12pm y 12pm–4pm, listados con su
 * número, vendedor y fecha/hora. Acepta un día o un rango de fechas y muestra
 * todos los pedidos de los vendedores.
 *
 * props:
 *  - request: función tipo api() / opsApi() que recibe la URL
 *  - endpoint: ruta base del corte (ej. /api/reportes/corte)
 *  - titulo, subtitulo: textos opcionales según el contexto
 */
export default function CorteTurno({
  request,
  endpoint,
  titulo = 'Corte del día',
  subtitulo = 'Pedidos por día y turno. Los de la noche (después de 4pm) se cuadran con el día siguiente.'
}) {
  const hoy = ymdLocal();
  const [abierto, setAbierto] = useState(false);
  const [desde, setDesde] = useState(hoy);
  const [hasta, setHasta] = useState(hoy);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const generar = () => {
    if (!desde || !hasta) return;
    if (desde > hasta) {
      setError('La fecha desde no puede ser mayor que la hasta.');
      return;
    }
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ desde, hasta });
    request(`${endpoint}?${params.toString()}`)
      .then((d) => setData(d))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  const abrir = () => {
    const siguiente = !abierto;
    setAbierto(siguiente);
    if (siguiente && !data) generar();
  };

  const rangoTexto =
    data && data.desde === data.hasta
      ? new Date(`${data.desde}T00:00:00`).toLocaleDateString('es-VE')
      : data
        ? `${new Date(`${data.desde}T00:00:00`).toLocaleDateString('es-VE')} – ${new Date(`${data.hasta}T00:00:00`).toLocaleDateString('es-VE')}`
        : '';

  const fechaLarga = (ymd) =>
    ymd
      ? new Date(`${ymd}T00:00:00`).toLocaleDateString('es-VE', {
          weekday: 'long',
          day: '2-digit',
          month: 'long'
        })
      : '';

  const tablaPedidos = (pedidos, keyBase) => (
    <div className="table-wrap">
      <table className="table ops-table">
        <thead>
          <tr>
            <th>Pedido</th>
            <th>Vendedor</th>
            <th>Día</th>
            <th>Fecha y hora</th>
          </tr>
        </thead>
        <tbody>
          {pedidos.map((p) => (
            <tr key={`${keyBase}-${p.numero}`}>
              <td>
                <strong>{p.numero}</strong>
              </td>
              <td>{p.vendedor}</td>
              <td>{p.dia || '—'}</td>
              <td>{p.fecha}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="card corte-card">
      <div className="card-head">
        <div>
          <h2>{titulo}</h2>
          <p className="muted">{subtitulo}</p>
        </div>
        <button className="btn btn-primary" onClick={abrir}>
          {abierto ? 'Ocultar corte' : 'Ver corte'}
        </button>
      </div>

      {!abierto && null}

      {abierto && (
        <>
          <div className="toolbar ops-toolbar">
            <label className="field">
              <span>Desde</span>
              <input
                className="input"
                type="date"
                value={desde}
                max={hasta}
                onChange={(e) => setDesde(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Hasta</span>
              <input
                className="input"
                type="date"
                value={hasta}
                min={desde}
                onChange={(e) => setHasta(e.target.value)}
              />
            </label>
            <button
              className="btn btn-primary"
              onClick={generar}
              disabled={loading || !desde || !hasta}
            >
              {loading ? 'Generando…' : 'Generar corte'}
            </button>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {data && (
            <>
              <p className="muted ops-small corte-rango">
                {rangoTexto} · {data.total ?? 0} pedido
                {data.total === 1 ? '' : 's'} en total
              </p>

              {(!data.dias || data.dias.length === 0) && (
                <p className="empty">No hay pedidos en este rango.</p>
              )}

              {(data.dias || []).map((d) => (
                <div className="corte-dia-bloque" key={d.fecha}>
                  <div className="corte-dia-head">
                    <strong>{fechaLarga(d.fecha)}</strong>
                    <span className="tag">
                      {d.total} pedido{d.total === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="corte-turnos">
                    {d.noche_total > 0 && (
                      <div className="corte-turno corte-turno-fuera">
                        <div className="corte-turno-head">
                          <strong>Noche del día anterior</strong>
                          <span className="tag tag-pendiente">
                            {d.noche_total} pedido{d.noche_total === 1 ? '' : 's'}
                          </span>
                        </div>
                        <p className="muted ops-small">
                          Pedidos después de las 4pm del día anterior.
                        </p>
                        {tablaPedidos(d.noche_pedidos, `noche-${d.fecha}`)}
                      </div>
                    )}

                    {d.manana_total > 0 && (
                      <div className="corte-turno">
                        <div className="corte-turno-head">
                          <strong>Mañana · 7:00 am – 12:00 pm</strong>
                          <span className="tag tag-aprobado">
                            {d.manana_total} pedido{d.manana_total === 1 ? '' : 's'}
                          </span>
                        </div>
                        {tablaPedidos(d.manana_pedidos, `manana-${d.fecha}`)}
                      </div>
                    )}

                    {d.tarde_total > 0 && (
                      <div className="corte-turno">
                        <div className="corte-turno-head">
                          <strong>Tarde · 12:00 pm – 4:00 pm</strong>
                          <span className="tag tag-aprobado">
                            {d.tarde_total} pedido{d.tarde_total === 1 ? '' : 's'}
                          </span>
                        </div>
                        {tablaPedidos(d.tarde_pedidos, `tarde-${d.fecha}`)}
                      </div>
                    )}

                    {d.madrugada_total > 0 && (
                      <div className="corte-turno corte-turno-fuera">
                        <div className="corte-turno-head">
                          <strong>Madrugada · antes de 7:00 am</strong>
                          <span className="tag tag-pendiente">
                            {d.madrugada_total} pedido{d.madrugada_total === 1 ? '' : 's'}
                          </span>
                        </div>
                        {tablaPedidos(d.madrugada_pedidos, `madrugada-${d.fecha}`)}
                      </div>
                    )}

                    {d.total === 0 && (
                      <p className="empty">Sin pedidos este día.</p>
                    )}
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
