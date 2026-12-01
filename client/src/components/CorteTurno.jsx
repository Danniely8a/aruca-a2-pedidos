import { useState } from 'react';

const ymdLocal = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;

/**
 * Corte de turno: pedidos de un día separados en 7am–12pm y 12pm–4pm,
 * listados con su número, vendedor y fecha/hora.
 *
 * props:
 *  - request: función tipo api() / opsApi() que recibe la URL
 *  - endpoint: ruta base del corte (ej. /api/reportes/corte)
 */
export default function CorteTurno({ request, endpoint }) {
  const [abierto, setAbierto] = useState(false);
  const [fecha, setFecha] = useState(ymdLocal());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const generar = (valor = fecha) => {
    if (!valor) return;
    setLoading(true);
    setError('');
    request(`${endpoint}?fecha=${encodeURIComponent(valor)}`)
      .then((d) => setData(d))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  const abrir = () => {
    const siguiente = !abierto;
    setAbierto(siguiente);
    if (siguiente && !data) generar();
  };

  return (
    <section className="card corte-card">
      <div className="card-head">
        <div>
          <h2>Corte de turno</h2>
          <p className="muted">
            Pedidos del día agrupados en 7am–12pm y 12pm–4pm, por vendedor.
          </p>
        </div>
        <button className="btn btn-primary" onClick={abrir}>
          {abierto ? 'Ocultar corte' : 'Ver corte de turno'}
        </button>
      </div>

      {!abierto && null}

      {abierto && (
        <>
          <div className="toolbar ops-toolbar">
            <label className="field">
              <span>Fecha del corte</span>
              <input
                className="input"
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
              />
            </label>
            <button
              className="btn btn-primary"
              onClick={() => generar()}
              disabled={loading || !fecha}
            >
              {loading ? 'Generando…' : 'Generar'}
            </button>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {data && (
            <>
              <div className="corte-turnos">
                {(data.turnos || []).map((t) => (
                  <div className="corte-turno" key={t.id}>
                    <div className="corte-turno-head">
                      <strong>{t.etiqueta}</strong>
                      <span className="tag tag-aprobado">
                        {t.total} pedido{t.total === 1 ? '' : 's'}
                      </span>
                    </div>

                    {t.pedidos.length === 0 ? (
                      <p className="empty">Sin pedidos en este turno.</p>
                    ) : (
                      <div className="table-wrap">
                        <table className="table ops-table">
                          <thead>
                            <tr>
                              <th>Pedido</th>
                              <th>Vendedor</th>
                              <th>Fecha y hora</th>
                            </tr>
                          </thead>
                          <tbody>
                            {t.pedidos.map((p) => (
                              <tr key={`${t.id}-${p.numero}`}>
                                <td>
                                  <strong>{p.numero}</strong>
                                </td>
                                <td>{p.vendedor}</td>
                                <td>{p.fecha}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {Number(data.fuera_turno) > 0 && (
                <p className="muted ops-small corte-fuera">
                  {data.fuera_turno} pedido
                  {data.fuera_turno === 1 ? '' : 's'} fuera del horario de
                  turnos (antes de 7am o después de 4pm).
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
