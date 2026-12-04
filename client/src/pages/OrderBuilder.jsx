import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, post } from '../api/client.js';
import { useCart } from '../context/CartContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import ClienteSelector from '../components/ClienteSelector.jsx';
import ProductoBuscador from '../components/ProductoBuscador.jsx';

const ETIQUETA_LISTA = { 1: 'Detal', 3: 'Mayor' };
const PASOS = ['tipo', 'cliente', 'productos', 'revision'];
const TITULOS = ['', 'Cliente y condiciones', 'Productos', 'Revisión y envío'];

const nuevoClienteVacio = {
  nombre: '',
  rif: '',
  telefono: '',
  direccion: '',
  correo: '',
  estado: 'activo',
  tipo_contribuyente: 'ordinario',
  moneda: 'USD'
};

// Los documentos de A2 siempre se manejan en dólares.
const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// Detecta vista móvil (misma consulta que el resto de la app).
function useEsMovil(consulta) {
  const [coincide, setCoincide] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(consulta).matches
  );
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const on = () => setCoincide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [consulta]);
  return coincide;
}

export default function OrderBuilder() {
  const cart = useCart();
  const toast = useToast();
  const navigate = useNavigate();
  const soloMovil = useEsMovil('(max-width: 860px)');
  const [paso, setPaso] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [modoCliente, setModoCliente] = useState('existente');
  const [nuevo, setNuevo] = useState(nuevoClienteVacio);
  const [creando, setCreando] = useState(false);
  const [errorCliente, setErrorCliente] = useState('');
  // Producto recién agregado: queda fijo arriba para ajustar la cantidad sin
  // tener que volver a bajar por la lista.
  const [reciente, setReciente] = useState(null);
  const [buscadorAbierto, setBuscadorAbierto] = useState(false);
  const [sugerencias, setSugerencias] = useState([]);
  const topRef = useRef(null);
  const tipo = cart.tipo;
  const esPresupuesto = tipo === 9;
  const nombreTipo = esPresupuesto ? 'presupuesto' : 'pedido';

  useEffect(() => {
    if (!cart.cliente?.id) return;
    let cancel = false;
    const query = cart.lista ? `?lista=${cart.lista}` : '';
    api(`/api/clientes/${cart.cliente.id}${query}`).catch(() => {
      if (cancel) return;
      cart.setCliente(null);
      setError('El cliente seleccionado ya no está disponible. Selecciona otro.');
    });
    return () => {
      cancel = true;
    };
  }, []);

  const campo = (name) => ({
    value: nuevo[name],
    onChange: (e) => setNuevo((n) => ({ ...n, [name]: e.target.value }))
  });

  const registrarCliente = async (e) => {
    e.preventDefault();
    setErrorCliente('');
    if (!nuevo.nombre.trim() || !nuevo.rif.trim()) {
      setErrorCliente('El nombre y el RIF del cliente son obligatorios.');
      return;
    }
    setCreando(true);
    try {
      const data = await post('/api/clientes', nuevo);
      await cart.setCliente(data.cliente);
      setNuevo(nuevoClienteVacio);
      setModoCliente('existente');
      toast.show(`Cliente ${data.cliente.nombre} registrado`);
    } catch (err) {
      setErrorCliente(err.message);
    } finally {
      setCreando(false);
    }
  };

  const enviar = async () => {
    setError('');
    if (!cart.cliente) {
      setPaso(1);
      setError('Selecciona o registra el cliente del documento.');
      return;
    }
    if (cart.cliente.activo === false) {
      setError('El cliente está inactivo. Actívalo en el A2 antes de enviar el pedido.');
      return;
    }
    const items = cart.lines
      .filter((l) => l.cantidad > 0)
      .map((l) => ({
        producto_id: l.producto.id,
        cantidad: l.cantidad,
        precio: l.precio
      }));
    if (items.length === 0) {
      setPaso(2);
      setError('Agrega al menos un producto con cantidad mayor a cero.');
      return;
    }
    if (tipo === 10) {
      const sinDisponible = cart.lines.find(
        (l) =>
          l.cantidad > 0 &&
          l.producto.existencia != null &&
          Number(l.producto.existencia) > 0 &&
          l.producto.disponible != null &&
          l.cantidad > Number(l.producto.disponible)
      );
      if (sinDisponible) {
        setPaso(2);
        setError(
          `"${sinDisponible.producto.descripcion}" solo tiene ${sinDisponible.producto.disponible} disponible(s).`
        );
        return;
      }
    }

    setEnviando(true);
    try {
      const data = await post('/api/pedidos', {
        cliente_id: cart.cliente.id,
        observacion: cart.observacion,
        lista: cart.lista || undefined,
        tipo,
        items
      });
      cart.reset();
      setPaso(0);
      toast.show(
        `${esPresupuesto ? 'Presupuesto' : 'Pedido'} ${data.pedido.numero} completado y enviado al A2`
      );
      navigate(`/pedidos/${data.pedido.id}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  };

  const agregarProducto = (p) => {
    if (tipo === 10) {
      const enCarrito =
        cart.lines.find((l) => l.producto.id === p.id)?.cantidad || 0;
      const existencia = Number(p.existencia) || 0;
      const disponible = Number(p.disponible ?? existencia) || 0;
      if (existencia > 0 && enCarrito + 1 > disponible) {
        setError(
          `"${p.descripcion}" solo tiene ${disponible} disponible(s).`
        );
        return;
      }
    }
    setError('');
    setReciente(p.id);
    cart.addItem(p);
  };

  const cambiarLista = (nivel) => {
    setError('');
    cart.setLista(nivel);
  };

  const irA = (indice) => {
    setError('');
    setPaso(indice);
  };

  const continuarDesdeCliente = () => {
    // El alta de un cliente nuevo se confirma con "Registrar cliente".
    if (modoCliente === 'nuevo' && !cart.cliente) {
      setError('Completa los datos y toca «Registrar cliente».');
      return;
    }
    if (!cart.cliente) {
      setError('Selecciona o registra el cliente del documento.');
      return;
    }
    if (cart.cliente.activo === false) {
      setError('El cliente está inactivo. Actívalo en el A2 para continuar.');
      return;
    }
    irA(2);
  };

  const continuarDesdeProductos = () => {
    if (cart.lines.filter((l) => l.cantidad > 0).length === 0) {
      setError('Agrega al menos un producto con cantidad mayor a cero.');
      return;
    }
    irA(3);
  };

  const lineas = cart.lines;
  const productoReciente = lineas.find((l) => l.producto.id === reciente);
  const otrosProductos = lineas.filter((l) => l.producto.id !== reciente);
  const itemCount = lineas.length;
  const puedeEnviar =
    !enviando &&
    lineas.some((l) => l.cantidad > 0) &&
    Boolean(cart.cliente) &&
    cart.cliente?.activo !== false;
  const etiquetaEnviar = esPresupuesto ? 'Enviar presupuesto' : 'Enviar pedido';

  const tarjetaProducto = (l, destacada) => (
    <div className={`wz-linea ${destacada ? 'is-reciente' : ''}`} key={l.producto.id}>
      <div className="wz-linea-head">
        <div>
          <span className="line-code">{l.producto.codigo}</span>
          <strong>{l.producto.descripcion}</strong>
          {l.esEspecial && <span className="tag tag-especial">precio especial</span>}
        </div>
        <button
          type="button"
          className="icon-btn"
          title="Quitar"
          onClick={() => {
            cart.removeItem(l.producto.id);
            if (destacada) setReciente(null);
          }}
        >
          ✕
        </button>
      </div>
      <div className="wz-linea-foot">
        <div className="wz-stepper">
          <button
            type="button"
            aria-label="Restar"
            onClick={() => cart.setCantidad(l.producto.id, Math.max(0, l.cantidad - 1))}
          >
            −
          </button>
          <input
            className="input input-num"
            type="number"
            min="0"
            inputMode="decimal"
            value={l.cantidad}
            onChange={(e) => cart.setCantidad(l.producto.id, e.target.value)}
          />
          <button
            type="button"
            aria-label="Sumar"
            onClick={() => cart.setCantidad(l.producto.id, l.cantidad + 1)}
          >
            +
          </button>
        </div>
        <div className="wz-linea-total">
          <small>
            {money(l.precio)} × {l.cantidad}
          </small>
          <strong>{money(l.subtotal)}</strong>
        </div>
      </div>
      {l.producto.disponible != null && destacada && (
        <div className="wz-linea-disp">
          Disponible {Number(l.producto.disponible)}
          {l.producto.existencia != null
            ? ` · Existencia ${Number(l.producto.existencia)}`
            : ''}
        </div>
      )}
    </div>
  );

  return (
    <div className="page order-page wizard">
      {paso === 0 ? (
        <div className="page-head">
          <div>
            <h1>Montar documento</h1>
            <p className="muted">
              Elige el tipo de documento, agrega productos y envíalo al sistema A2.
            </p>
          </div>
        </div>
      ) : (
        <header className="wz-head">
          <button
            type="button"
            className="wz-back"
            onClick={() => irA(paso - 1)}
            aria-label="Atrás"
          >
            ←<span>Atrás</span>
          </button>
          <div className="wz-head-copy">
            <small>
              Paso {paso} de {PASOS.length - 1}
            </small>
            <strong>{TITULOS[paso]}</strong>
          </div>
          <span className={`summary-type ${esPresupuesto ? 'is-presupuesto' : ''}`}>
            {esPresupuesto ? 'Presupuesto' : 'Pedido'}
          </span>
        </header>
      )}

      {paso === 0 && (
        <div className="wz-tipos">
          <button
            type="button"
            className={`wz-tipo ${tipo === 10 ? 'is-selected' : ''}`}
            onClick={() => {
              cart.setTipo(10);
              setPaso(1);
            }}
          >
            <strong>Pedido</strong>
            <span>Documento de venta que descuenta inventario en el A2.</span>
            <em>Empezar →</em>
          </button>
          <button
            type="button"
            className={`wz-tipo ${tipo === 9 ? 'is-selected' : ''}`}
            onClick={() => {
              cart.setTipo(9);
              setPaso(1);
            }}
          >
            <strong>Presupuesto</strong>
            <span>Cotización para el cliente, sin descuento de inventario.</span>
            <em>Empezar →</em>
          </button>
        </div>
      )}

      {paso === 1 && (
        <section className="card wz-card">
          <div className="wz-block">
            <div className="wz-block-head">
              <h2>Cliente</h2>
              <div className="tabs">
                <button
                  type="button"
                  className={`tab ${modoCliente === 'existente' ? 'active' : ''}`}
                  onClick={() => setModoCliente('existente')}
                >
                  Existente
                </button>
                <button
                  type="button"
                  className={`tab ${modoCliente === 'nuevo' ? 'active' : ''}`}
                  onClick={() => setModoCliente('nuevo')}
                >
                  Cliente nuevo
                </button>
              </div>
            </div>

            {modoCliente === 'existente' ? (
              <>
                <ClienteSelector
                  value={cart.cliente?.id || null}
                  onChange={(c) => cart.setCliente(c)}
                  autoFocus={!cart.cliente}
                />
                {cart.cliente && Object.keys(cart.precios).length > 0 && (
                  <p className="hint">
                    Este cliente tiene {Object.keys(cart.precios).length} producto(s) con
                    precio especial aplicado automáticamente.
                  </p>
                )}
              </>
            ) : (
              <form onSubmit={registrarCliente}>
                {errorCliente && (
                  <div className="alert alert-error">{errorCliente}</div>
                )}
                <div className="form-grid">
                  <label className="field span-2">
                    <span>Nombre del cliente *</span>
                    <input
                      className="input"
                      placeholder="Razón social o nombre comercial"
                      required
                      {...campo('nombre')}
                    />
                  </label>
                  <label className="field">
                    <span>RIF *</span>
                    <input
                      className="input"
                      placeholder="J-12345678-9"
                      required
                      {...campo('rif')}
                    />
                  </label>
                  <label className="field">
                    <span>Teléfono</span>
                    <input
                      className="input"
                      placeholder="0212-5550000"
                      {...campo('telefono')}
                    />
                  </label>
                  <label className="field span-2">
                    <span>Dirección</span>
                    <input
                      className="input"
                      placeholder="Avenida, sector, número"
                      {...campo('direccion')}
                    />
                  </label>
                  <label className="field span-2">
                    <span>Correo</span>
                    <input
                      className="input"
                      type="email"
                      placeholder="cliente@correo.com"
                      {...campo('correo')}
                    />
                  </label>
                  <label className="field">
                    <span>Estado del cliente</span>
                    <select className="input" {...campo('estado')}>
                      <option value="activo">Activo</option>
                      <option value="inactivo">Inactivo</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Tipo de contribuyente</span>
                    <select className="input" {...campo('tipo_contribuyente')}>
                      <option value="ordinario">Ordinario</option>
                      <option value="especial">Especial</option>
                    </select>
                  </label>
                </div>
                <button className="btn btn-primary" disabled={creando} type="submit">
                  {creando ? 'Registrando…' : 'Registrar cliente'}
                </button>
              </form>
            )}
          </div>

          <div className="wz-block">
            <div className="wz-block-head">
              <h2>Condiciones</h2>
            </div>
            <div className="order-conditions">
              <div className="condition-box">
                <span>Moneda</span>
                <strong>USD · $</strong>
                <small>Dólares estadounidenses</small>
              </div>
              <div className="condition-box">
                <span>Lista de precios</span>
                <div className="tabs">
                  <button
                    type="button"
                    className={`tab ${cart.lista === 1 ? 'active' : ''}`}
                    onClick={() => cambiarLista(1)}
                  >
                    Detal
                  </button>
                  <button
                    type="button"
                    className={`tab ${cart.lista === 3 ? 'active' : ''}`}
                    onClick={() => cambiarLista(3)}
                  >
                    Mayor
                  </button>
                </div>
                <small>
                  Se aplica «{ETIQUETA_LISTA[cart.lista] || 'Detal'}» a todo el documento
                  y se recalculan los importes.
                </small>
              </div>
            </div>
            {itemCount > 0 && (
              <div className="wz-total-hint">
                <div>
                  <span>Total actualizado</span>
                  <small>
                    Subtotal {money(cart.subtotal)} · Impuestos {money(cart.impuestos)}
                  </small>
                </div>
                <strong>{money(cart.total)}</strong>
              </div>
            )}
          </div>

          <div className="wz-block">
            <div className="wz-block-head">
              <h2>Observaciones</h2>
            </div>
            <textarea
              className="input textarea"
              rows={3}
              placeholder="Instrucciones de entrega, referencias, horarios…"
              value={cart.observacion}
              onChange={(e) => cart.setObservacion(e.target.value)}
            />
          </div>
        </section>
      )}

      {paso === 2 && soloMovil && (
        <div className="wzm">
          {/* Buscador siempre arriba */}
          <div className="wzm-buscador">
            <ProductoBuscador
              lista={cart.lista}
              tipo={tipo}
              onSelect={agregarProducto}
              onSugerencias={setSugerencias}
              onOpenChange={setBuscadorAbierto}
            />
          </div>

          {/* Encabezado de la lista */}
          {lineas.length > 0 && (
            <div className="wzm-lista-head">
              <strong>
                {itemCount} producto{itemCount === 1 ? '' : 's'}
              </strong>
              <span>{cart.count} unidad{cart.count === 1 ? '' : 'es'}</span>
            </div>
          )}

          {/* Tabla compacta tipo hoja de cálculo */}
          {lineas.length === 0 ? (
            <div className="wzm-vacio">
              <p>Busca por código o nombre y agrega productos.</p>
            </div>
          ) : (
            <div className="wzm-tabla-wrap">
              <table className="wzm-tabla">
                <thead>
                  <tr>
                    <th scope="col" className="wzm-col-cod">Código</th>
                    <th scope="col">Producto</th>
                    <th scope="col" className="wzm-col-cant">Cant.</th>
                    <th scope="col" className="wzm-col-precio">Precio</th>
                    <th scope="col" className="wzm-col-del" aria-label="Quitar"></th>
                  </tr>
                </thead>
                <tbody>
                  {lineas.map((l) => (
                    <tr
                      key={l.producto.id}
                      className={reciente === l.producto.id ? 'is-reciente' : ''}
                    >
                      <td className="wzm-col-cod wzm-cod">{l.producto.codigo}</td>
                      <td className="wzm-nombre">
                        <span className="wzm-desc">{l.producto.descripcion}</span>
                        {l.esEspecial && (
                          <span className="wzm-tag">precio especial</span>
                        )}
                      </td>
                      <td className="wzm-col-cant">
                        <input
                          className="wzm-cant"
                          type="number"
                          min="0"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={l.cantidad}
                          onChange={(e) =>
                            cart.setCantidad(l.producto.id, e.target.value)
                          }
                          aria-label={`Cantidad de ${l.producto.descripcion}`}
                        />
                      </td>
                      <td className="wzm-col-precio wzm-precio">
                        <strong>{money(l.subtotal)}</strong>
                        <span>{money(l.precio)} c/u</span>
                      </td>
                      <td className="wzm-col-del">
                        <button
                          type="button"
                          className="wzm-del"
                          aria-label={`Quitar ${l.producto.descripcion}`}
                          onClick={() => {
                            cart.removeItem(l.producto.id);
                            if (reciente === l.producto.id) setReciente(null);
                          }}
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {paso === 2 && !soloMovil && (
        <div className={`wz-productos ${buscadorAbierto || sugerencias.length > 0 ? 'is-buscando' : ''}`}>
          <div className="card wz-card wz-fijo">
            <ProductoBuscador
              lista={cart.lista}
              tipo={tipo}
              onSelect={agregarProducto}
              onSugerencias={setSugerencias}
              onOpenChange={setBuscadorAbierto}
            />

            {productoReciente ? (
              <div className="wz-reciente">
                <div className="wz-reciente-title">
                  <span className="tag tag-aprobado">Agregado</span>
                  <small>Ajusta la cantidad</small>
                </div>
                {tarjetaProducto(productoReciente, true)}
              </div>
            ) : (
              <p className="wz-hint">
                Busca por código o descripción, o toca una sugerencia. El producto que
                agregues queda aquí arriba para ajustar la cantidad.
              </p>
            )}

            {sugerencias.length > 0 && (
              <div className="wz-sugerencias">
                <span className="wz-sug-label">Sugerencias</span>
                <div className="wz-chips" onMouseDown={(e) => e.preventDefault()}>
                  {sugerencias.slice(0, 6).map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      className="wz-chip"
                      onClick={() => agregarProducto(p)}
                    >
                      <strong>{p.codigo}</strong>
                      <span>{p.descripcion}</span>
                      <em>{money(p.precio)}</em>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="wz-lista-head">
              <span>
                {itemCount} producto{itemCount === 1 ? '' : 's'} en el {nombreTipo}
              </span>
              {itemCount > 0 && (
                <span className="wz-lista-total">Total {money(cart.total)}</span>
              )}
            </div>

            {otrosProductos.length > 0 && (
              <div className="wz-lista-inline">
                {otrosProductos.map((l) => tarjetaProducto(l, false))}
              </div>
            )}
          </div>

          <div className="wz-lista">
            {otrosProductos.length === 0 ? (
              <div className="empty-state">
                <p>Aquí verás los demás productos que agregues.</p>
              </div>
            ) : (
              otrosProductos.map((l) => tarjetaProducto(l, false))
            )}
          </div>
        </div>
      )}

      {paso === 3 && (
        <section className="card wz-card">
          <div className="alert alert-info wz-tipo-resumen">
            <strong>
              {esPresupuesto ? 'Presupuesto' : 'Pedido'} (tipo {tipo})
            </strong>
            <button type="button" className="link" onClick={() => irA(0)}>
              Cambiar
            </button>
          </div>

          <div className="wz-rev-block">
            <div className="wz-rev-title">
              <h3>Cliente</h3>
              <button type="button" className="link" onClick={() => irA(1)}>
                Editar
              </button>
            </div>
            <strong>{cart.cliente?.nombre || 'Sin cliente'}</strong>
            <span className="muted">
              {[cart.cliente?.rif, cart.cliente?.telefono, cart.cliente?.direccion]
                .filter(Boolean)
                .join(' · ') || '—'}
            </span>
            {cart.cliente?.activo === false && (
              <p className="hint hint-error">
                El cliente está inactivo y no puede recibir pedidos.
              </p>
            )}
          </div>

          <div className="wz-rev-block">
            <div className="wz-rev-title">
              <h3>
                Productos <span className="muted">({itemCount})</span>
              </h3>
              <button type="button" className="link" onClick={() => irA(2)}>
                Editar
              </button>
            </div>
            {itemCount === 0 ? (
              <p className="muted">Sin productos.</p>
            ) : (
              lineas.map((l) => (
                <div className="wz-rev-item" key={l.producto.id}>
                  <div>
                    <strong>{l.producto.descripcion}</strong>
                    <span>
                      {l.producto.codigo} · {money(l.precio)} × {l.cantidad}
                    </span>
                  </div>
                  <strong>{money(l.subtotal)}</strong>
                </div>
              ))
            )}
          </div>

          <div className="wz-rev-block">
            <div className="wz-rev-title">
              <h3>Condiciones</h3>
              <button type="button" className="link" onClick={() => irA(1)}>
                Editar
              </button>
            </div>
            <div className="kv">
              <div>
                <span>Moneda</span>
                <strong>USD ($)</strong>
              </div>
              <div>
                <span>Lista de precios</span>
                <strong>{ETIQUETA_LISTA[cart.lista] || 'Detal'}</strong>
              </div>
              <div>
                <span>Observaciones</span>
                <strong>{cart.observacion || '—'}</strong>
              </div>
            </div>
          </div>

          <div className="wz-rev-totales">
            <div className="total-row">
              <span>Subtotal</span>
              <span>{money(cart.subtotal)}</span>
            </div>
            <div className="total-row">
              <span>Impuestos ({Math.round(cart.taxRate * 100)}%)</span>
              <span>{money(cart.impuestos)}</span>
            </div>
            <div className="total-row total-final">
              <span>Total</span>
              <span>{money(cart.total)}</span>
            </div>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          <div className="wz-enviar">
            <button
              type="button"
              className="btn btn-primary btn-block btn-lg"
              onClick={enviar}
              disabled={!puedeEnviar}
            >
              {enviando ? 'Enviando…' : etiquetaEnviar}
            </button>
            <p className="hint">
              Al enviar, el documento queda completado y registrado en el sistema A2.
            </p>
          </div>
        </section>
      )}

      {error && paso !== 3 && (
        <div className="alert alert-error wz-error">{error}</div>
      )}

      {paso === 1 && (
        <div className="wz-bar">
          <div className="wz-bar-info">
            <span>Cliente</span>
            <strong className="wz-bar-cliente">
              {cart.cliente?.nombre || 'Sin cliente'}
            </strong>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={continuarDesdeCliente}
            disabled={!cart.cliente || cart.cliente.activo === false}
          >
            Continuar →
          </button>
        </div>
      )}

      {paso === 2 && (
        <div className={`wz-bar wzm-bar ${buscadorAbierto ? 'is-hidden' : ''}`}>
          <div className="wzm-bar-meta">
            <div>
              <span>{itemCount} producto{itemCount === 1 ? '' : 's'}</span>
              <strong>{cart.count} u.</strong>
            </div>
            <div className="wzm-bar-total">
              <span>Total</span>
              <strong>{money(cart.total)}</strong>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary wzm-bar-btn"
            onClick={continuarDesdeProductos}
            disabled={itemCount === 0}
          >
            Continuar →
          </button>
        </div>
      )}

      {paso === 3 && (
        <div className="wz-bar">
          <div className="wz-bar-info">
            <span>Total {nombreTipo}</span>
            <strong>{money(cart.total)}</strong>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={enviar}
            disabled={!puedeEnviar}
          >
            {enviando ? 'Enviando…' : etiquetaEnviar}
          </button>
        </div>
      )}
    </div>
  );
}
