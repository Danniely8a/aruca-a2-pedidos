import { Router } from 'express';
import { store } from '../store/index.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, ApiError } from '../middleware/errors.js';

const router = Router();

// El catálogo completo de precios casi no cambia: se reutiliza por 30 segundos
// para que abrir el montaje sea instantáneo. Las acciones que modifican precios
// (configuración) no dependen de este cache porque el listado se relee al filtrar.
const CACHE_MS = 30000;
const cacheProductos = new Map();
const enVuelo = new Map();

const claveCache = ({ q = '', categoria = '', lista }) =>
  `${q.trim().toLowerCase()}|${categoria}|${lista || ''}`;

function limpiarCache() {
  cacheProductos.clear();
  enVuelo.clear();
}
export { limpiarCache as invalidarCacheProductos };

function listarProductosCacheados(filtros) {
  const clave = claveCache(filtros);
  const guardado = cacheProductos.get(clave);
  if (guardado && Date.now() - guardado.ts < CACHE_MS) return Promise.resolve(guardado.items);

  // Si dos peticiones iguales llegan a la vez, comparten la misma consulta.
  if (enVuelo.has(clave)) return enVuelo.get(clave);

  const promesa = store
    .listProducts(filtros)
    .then((items) => {
      cacheProductos.set(clave, { ts: Date.now(), items });
      return items;
    })
    .finally(() => enVuelo.delete(clave));

  enVuelo.set(clave, promesa);
  return promesa;
}

router.use(requireAuth);

router.get(
  '/productos',
  asyncHandler(async (req, res) => {
    const { q = '', categoria = '', lista } = req.query;
    // La pantalla de Productos pide `full=1` (con todos los campos del A2);
    // el buscador de pedidos usa la versión liviana.
    const full = req.query.full === '1' || req.query.full === 'true';
    const items = await listarProductosCacheados({ q, categoria, lista });
    const datos = full
      ? items
      : items.map((p) => ({
          id: p.id,
          codigo: p.codigo,
          descripcion: p.descripcion,
          categoria: p.categoria,
          unidad: p.unidad,
          precio: p.precio,
          precio_detal: p.precio_detal,
          precio_mayor: p.precio_mayor,
          existencia: p.existencia,
          disponible: p.disponible
        }));
    res.set('Cache-Control', 'private, max-age=15');
    res.json({ items: datos, total: datos.length });
  })
);

router.get(
  '/productos/categorias',
  asyncHandler(async (_req, res) => {
    res.json({ items: await store.listCategories() });
  })
);

router.get(
  '/clientes',
  asyncHandler(async (req, res) => {
    const { q = '' } = req.query;
    const vendedorId = req.user.rol === 'admin' ? null : req.user.id;
    const items = await store.listCustomers({ q, vendedorId });
    res.json({ items, total: items.length });
  })
);

router.post(
  '/clientes',
  asyncHandler(async (req, res) => {
    const {
      nombre = '',
      rif = '',
      telefono = '',
      direccion = '',
      correo = '',
      estado = 'activo',
      tipo_contribuyente = 'ordinario',
      moneda = 'USD'
    } = req.body || {};

    if (!String(nombre).trim()) throw new ApiError(400, 'El nombre del cliente es obligatorio');
    if (!String(rif).trim()) throw new ApiError(400, 'El RIF del cliente es obligatorio');
    if (!['activo', 'inactivo'].includes(estado)) {
      throw new ApiError(400, 'Estado del cliente no válido');
    }
    if (!['especial', 'ordinario'].includes(tipo_contribuyente)) {
      throw new ApiError(400, 'Tipo de contribuyente no válido');
    }
    if (String(correo).trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(correo).trim())) {
      throw new ApiError(400, 'El correo del cliente no es válido');
    }

    const existente = await store.findCustomerByRif(rif);
    if (existente) {
      throw new ApiError(409, 'Ya existe un cliente con ese RIF');
    }

    const cliente = await store.createCustomer({
      nombre: String(nombre).trim(),
      rif: String(rif).trim(),
      telefono: String(telefono).trim(),
      direccion: String(direccion).trim(),
      correo: String(correo).trim(),
      estado,
      tipo_contribuyente,
      moneda,
      vendedor_id: req.user.id
    });

    res.status(201).json({ cliente });
  })
);

router.get(
  '/clientes/:id',
  asyncHandler(async (req, res) => {
    const vendedorId = req.user.rol === 'admin' ? null : req.user.id;
    const cliente = await store.getCustomer(req.params.id, vendedorId);
    if (!cliente) throw new ApiError(404, 'Cliente no encontrado');

    // Si el vendedor elige una lista manual (precio mayor / mayor Bs), esa
    // lista manda y no se aplican los precios negociados del cliente.
    const n = Number(req.query.lista);
    const lista = Number.isInteger(n) && n >= 1 && n <= 6 ? n : null;

    let precios = [];
    if (!lista) {
      if (store.customerPrices) {
        precios = await store.customerPrices(cliente.id);
      } else {
        precios = (await store.listProducts()).map((p) => ({ producto_id: p.id })).filter(Boolean);
      }
    }
    res.json({ cliente, precios });
  })
);

export default router;
