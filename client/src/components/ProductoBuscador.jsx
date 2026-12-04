import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { useCart } from '../context/CartContext.jsx';

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

// Resultados recientes compartidos entre visitas a la pantalla.
const RECIENTES_KEY = 'a2_busquedas';
const leerRecientes = (lista) => {
  try {
    const ids = JSON.parse(localStorage.getItem(RECIENTES_KEY)) || [];
    return ids.map((id) => lista[id]).filter(Boolean);
  } catch {
    return [];
  }
};

export default function ProductoBuscador({
  onSelect,
  lista,
  tipo = 10,
  onSugerencias,
  onOpenChange
}) {
  const cart = useCart();
  const [q, setQ] = useState('');
  const [categoria, setCategoria] = useState('');
  const [items, setItems] = useState([]);
  const [catalogo, setCatalogo] = useState([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activo, setActivo] = useState(0);
  const [recientes, setRecientes] = useState([]);
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  // Evita reabrir la lista justo después de seleccionar un producto.
  const noReabrirRef = useRef(false);

  // Catálogo liviano: pinta resultados al instante mientras llega la búsqueda.
  useEffect(() => {
    let cancel = false;
    api(`/api/productos${lista ? `?lista=${lista}` : ''}`)
      .then((d) => {
        if (cancel) return;
        setCatalogo(d.items || []);
        setRecientes(leerRecientes(d.items || []));
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, [lista]);

  useEffect(() => {
    let cancel = false;
    // La categoría se filtra en memoria (el A2 no busca por categoría en `q`).
    const term = q.trim();
    if (!term) {
      setLoading(false);
      setItems([]);
      return undefined;
    }
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: term });
        if (lista) params.set('lista', lista);
        const data = await api(`/api/productos?${params.toString()}`);
        if (!cancel) {
          setItems(data.items || []);
          setActivo(0);
        }
      } catch {
        if (!cancel) setItems([]);
      } finally {
        if (!cancel) setLoading(false);
      }
    }, 180);
    return () => {
      cancel = true;
      clearTimeout(t);
    };
  }, [q, lista, categoria]);

  useEffect(() => {
    const onClick = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    // Al desplazar la página se cierra el desplegable para no dejar la lista
    // "pegada" tapando la tabla (especialmente en el teléfono).
    const onScroll = (e) => {
      if (!open) return;
      // El scroll interno del propio desplegable no lo cierra.
      if (e.target && e.target.closest && e.target.closest('.wz-resultados')) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onClick);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  const recientesVisibles = useMemo(() => recientes.filter(Boolean), [recientes]);
  const categorias = useMemo(() => {
    const vistas = new Map();
    catalogo.forEach((p) => {
      if (p.categoria && !vistas.has(p.categoria)) vistas.set(p.categoria, 0);
      if (p.categoria) vistas.set(p.categoria, vistas.get(p.categoria) + 1);
    });
    return [...vistas.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([nombre]) => nombre);
  }, [catalogo]);

  const cargarCatalogo = async () => {
    if (catalogo.length) return catalogo;
    try {
      const d = await api(`/api/productos${lista ? `?lista=${lista}` : ''}`);
      const nuevos = d.items || [];
      setCatalogo(nuevos);
      setRecientes(leerRecientes(nuevos));
      return nuevos;
    } catch {
      return [];
    }
  };

  const resultados = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term && !categoria) {
      // Sin escribir: recientes + catálogo para tocar y agregar rápido.
      const base = recientesVisibles.length
        ? [...recientesVisibles, ...catalogo]
        : catalogo;
      const vistos = new Set();
      return base
        .filter((p) => {
          if (vistos.has(p.id)) return false;
          vistos.add(p.id);
          return true;
        })
        .slice(0, 60);
    }
    const enCategoria = categoria
      ? catalogo.filter((p) => p.categoria === categoria)
      : [];
    const encontrados = [...items, ...enCategoria].filter(
      (p) =>
        (!categoria || p.categoria === categoria) &&
        // Con categoría, la búsqueda dentro de ella es por descripción o código.
        (!term ||
          p.descripcion.toLowerCase().includes(term) ||
          String(p.codigo || '').toLowerCase().includes(term))
    );
    const vistos = new Set();
    return encontrados.filter((p) => {
      if (vistos.has(p.id)) return false;
      vistos.add(p.id);
      return true;
    });
  }, [q, items, catalogo, recientesVisibles, categoria]);

  useEffect(() => {
    onSugerencias?.(q.trim() && !categoria ? resultados.slice(0, 6) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultados, q, categoria]);

  const disponibleDe = (p) => {
    const existencia = Number(p.existencia) || 0;
    const disponible = Number(p.disponible ?? existencia) || 0;
    return { existencia, disponible };
  };

  // Sin stock se puede seguir agregando si el producto ya está en el documento
  // (el backend no lo bloquea); solo se impide agregarlo por primera vez.
  const sinDisponible = (p) => {
    const { existencia, disponible } = disponibleDe(p);
    return tipo === 10 && existencia > 0 && disponible <= 0;
  };

  const enDocumento = (id) => cart.items.find((i) => i.producto.id === id);

  const detalle = (p) => {
    const { existencia, disponible } = disponibleDe(p);
    if (sinDisponible(p)) return 'Sin disponible';
    return `Disp. ${disponible}${existencia ? ` · Exist. ${existencia}` : ''}`;
  };

  const elegir = (p) => {
    const enDoc = enDocumento(p.id);
    if (sinDisponible(p) && !enDoc) return;
    try {
      const ids = JSON.parse(localStorage.getItem(RECIENTES_KEY)) || [];
      const nuevos = [p.id, ...ids.filter((id) => id !== p.id)].slice(0, 8);
      localStorage.setItem(RECIENTES_KEY, JSON.stringify(nuevos));
      setRecientes(leerRecientes([p, ...catalogo, ...items]));
    } catch {
      /* almacenamiento no disponible */
    }
    setOpen(false);
    onSelect(p);
    setQ('');
    setCategoria('');
    // Al devolver el foco al buscador para seguir tecleando, NO se debe
    // reabrir la lista de resultados (el onFocus la abriría otra vez).
    noReabrirRef.current = true;
    inputRef.current?.focus();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      setActivo((a) => Math.min(a + 1, resultados.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActivo((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter') {
      if (!open) return;
      e.preventDefault();
      const p = resultados[activo];
      if (p) elegir(p);
    } else if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  const vacio = !q.trim() && !categoria && catalogo.length === 0;
  const mostrarCategorias = categorias.length > 0;

  return (
    <div className="combo wz-combo" ref={boxRef}>
      <div className="wz-buscador">
        <span className="wz-buscador-icon" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
        </span>
        <input
          ref={inputRef}
          className="input"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          placeholder="Buscar por código, descripción o categoría…"
          value={q}
          onFocus={async () => {
            // Si venimos de seleccionar un producto, no reabrir la lista.
            if (noReabrirRef.current) {
              noReabrirRef.current = false;
              return;
            }
            setOpen(true);
            await cargarCatalogo();
          }}
          onChange={(e) => {
            setQ(e.target.value);
            if (e.target.value) setCategoria('');
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        {q && (
          <button
            type="button"
            className="wz-buscador-clear"
            aria-label="Limpiar búsqueda"
            onClick={() => {
              setQ('');
              setCategoria('');
              inputRef.current?.focus();
            }}
          >
            ✕
          </button>
        )}
      </div>

      {mostrarCategorias && (
        <div className="wz-categorias">
          <button
            type="button"
            className={`wz-categoria ${!categoria ? 'is-activa' : ''}`}
            onClick={() => {
              setCategoria('');
              setOpen(true);
              inputRef.current?.focus();
            }}
          >
            Todo
          </button>
          {categorias.map((c) => (
            <button
              type="button"
              key={c}
              className={`wz-categoria ${categoria === c ? 'is-activa' : ''}`}
              onClick={() => {
                setCategoria(c);
                setOpen(true);
                inputRef.current?.focus();
              }}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      {open && (
        <div className="combo-list wz-resultados">
          {loading && q.trim() && <div className="combo-empty">Buscando…</div>}
          {!loading && !q.trim() && !categoria && recientesVisibles.length > 0 && (
            <div className="wz-resultados-head">
              <span>Recientes</span>
            </div>
          )}
          {!loading && q.trim() && resultados.length === 0 && (
            <div className="combo-empty">Sin productos para “{q.trim()}”</div>
          )}
          {!loading &&
            resultados.map((p, i) => {
              const { disponible } = disponibleDe(p);
              const enDoc = enDocumento(p.id);
              const bloqueado = sinDisponible(p) && !enDoc;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`wz-resultado ${i === activo ? 'is-activo' : ''}`}
                  disabled={bloqueado}
                  onMouseEnter={() => setActivo(i)}
                  onClick={() => elegir(p)}
                >
                  <div className="wz-resultado-main">
                    <strong>{p.descripcion}</strong>
                    <span>
                      {p.codigo}
                      {p.categoria ? ` · ${p.categoria}` : ''}
                    </span>
                  </div>
                  <div className="wz-resultado-lado">
                    <strong className={Number(p.precio) === 0 ? 'is-cero' : ''}>
                      {money(p.precio)}
                    </strong>
                    <span className={bloqueado ? 'is-sin' : ''}>
                      {detalle(p)}
                    </span>
                    {enDoc && (
                      <span className="wz-resultado-doc">
                        {enDoc.cantidad} en el documento
                      </span>
                    )}
                  </div>
                  <span className="wz-resultado-add" aria-hidden="true">
                    +
                  </span>
                </button>
              );
            })}
          {vacio && <div className="combo-empty">Cargando catálogo…</div>}
        </div>
      )}
    </div>
  );
}
