import { Router } from 'express';
import { store } from '../store/index.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errors.js';

const router = Router();
router.use(requireAuth);

// Cada vendedor ve únicamente las cuentas de sus clientes. El admin ve todas
// y puede filtrar por vendedor.
async function alcance(req) {
  if (req.user.rol === 'admin') {
    return { vendedor: req.query.vendedor || '', esAdmin: true };
  }
  const codigo = await store.codigoVendedor(req.user.id);
  return { vendedor: codigo || '__none__', esAdmin: false };
}

// Lista de vendedores para el filtro (solo admin).
router.get(
  '/cuentas-por-cobrar/vendedores',
  asyncHandler(async (req, res) => {
    if (req.user.rol !== 'admin') return res.json({ items: [] });
    const items = await store.listVendedores();
    res.json({ items });
  })
);

// Ítems (productos) de un documento de cuentas por cobrar, para el modal.
router.get(
  '/cuentas-por-cobrar/documento',
  asyncHandler(async (req, res) => {
    const { vendedor, esAdmin } = await alcance(req);
    const numero = req.query.numero || '';
    if (!numero) return res.json({ numero, items: [], linked: false });
    const datos = await store.listReceivableItems({ numero, vendedor, esAdmin });
    res.json(datos);
  })
);

router.get(
  '/cuentas-por-cobrar',
  asyncHandler(async (req, res) => {
    const { vendedor } = await alcance(req);

    // Detalle de un cliente: se valida que pertenezca al alcance del usuario.
    const clientCode = req.query.client || '';
    if (clientCode) {
      const datos = await store.listReceivables({ clientCode });
      const docs = datos.documents || [];
      const permitido =
        req.user.rol === 'admin' ||
        docs.some((d) => String(d.vendor_code || '') === String(vendedor));
      if (!permitido) {
        return res.status(403).json({ error: 'No tienes acceso a este cliente' });
      }
      return res.json(datos);
    }

    const datos = await store.listReceivables({
      q: req.query.q || '',
      vendedor
    });
    res.json(datos);
  })
);

export default router;
