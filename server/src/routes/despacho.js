import { Router } from 'express';
import { despachoStore } from '../store/despacho.js';
import { requireOpsAuth } from '../middleware/opsAuth.js';
import { asyncHandler, ApiError } from '../middleware/errors.js';
import { eventos } from '../notifications/service.js';

const router = Router();
router.use(requireOpsAuth);

// Solo el personal de despacho (Leo/Nelson) o el jefe de almacén pueden operar.
function requireDespacho(req, res, next) {
  const rol = req.operario?.rol;
  if (rol !== 'despacho' && rol !== 'jefe') {
    return res.status(403).json({ error: 'Requiere acceso a despacho' });
  }
  next();
}

router.get(
  '/pedidos',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const modo = req.query.modo || 'por_recibir';
    const despachadorId = req.query.despachador_id ? Number(req.query.despachador_id) : null;
    const items = await despachoStore.listDespacho({ modo, despachadorId });
    res.json({ items, total: items.length });
  })
);

// Choferes/despachadores (Leo, Nelson) para el filtro.
router.get(
  '/despachadores',
  requireDespacho,
  asyncHandler(async (_req, res) => {
    const items = await despachoStore.listDespachadores();
    res.json({ items });
  })
);

router.get(
  '/resumen',
  requireDespacho,
  asyncHandler(async (_req, res) => {
    const [porRecibir, enCamino, entregados] = await Promise.all([
      despachoStore.listDespacho({ modo: 'por_recibir' }),
      despachoStore.listDespacho({ modo: 'en_camino' }),
      despachoStore.listDespacho({ modo: 'entregados' })
    ]);
    res.json({
      por_recibir: porRecibir.length,
      en_camino: enCamino.length,
      entregados: entregados.length
    });
  })
);

router.get(
  '/pedidos/:id',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const pedido = await despachoStore.getOne(req.params.id);
    if (!pedido) throw new ApiError(404, 'Pedido no encontrado en despacho');
    res.json({ pedido });
  })
);

router.post(
  '/pedidos/:id/recibir',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const esViernes = req.body?.es_viernes === true;
    const pedido = await despachoStore.recibirPedido(req.params.id, req.operario, {
      esViernes
    });
    // Pedido despachado (sale a ruta) → avisar al vendedor responsable.
    eventos
      .pedidoDespachado({
        orderId: pedido?.id ?? req.params.id,
        numero: pedido?.numero
      })
      .catch((e) => console.warn('[notif] despachado:', e.message));
    res.json({ pedido });
  })
);

router.post(
  '/pedidos/:id/entregar',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const pedido = await despachoStore.entregarPedido(req.params.id, req.operario, {
      nota: req.body?.nota || '',
      receptor: req.body?.receptor || ''
    });
    // Pedido entregado → avisar al vendedor responsable.
    eventos
      .pedidoEntregado({
        orderId: pedido?.id ?? req.params.id,
        numero: pedido?.numero
      })
      .catch((e) => console.warn('[notif] entregado:', e.message));
    res.json({ pedido });
  })
);

// Detalle completo del pedido (para el chofer).
router.get(
  '/pedidos/:id/detalle',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const data = await despachoStore.getDetalle(req.params.id);
    if (!data) throw new ApiError(404, 'Pedido no encontrado en despacho');
    res.json(data);
  })
);

// Hoja de ruta del día agrupada por zona.
router.get(
  '/hoja-ruta',
  requireDespacho,
  asyncHandler(async (_req, res) => {
    const grupos = await despachoStore.hojaRuta();
    res.json({ grupos });
  })
);

router.post(
  '/pedidos/:id/viernes',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const pedido = await despachoStore.marcarViernes(
      req.params.id,
      req.body?.es_viernes === true
    );
    res.json({ pedido });
  })
);

router.get(
  '/zonas',
  requireDespacho,
  asyncHandler(async (_req, res) => {
    const items = await despachoStore.listZonas();
    res.json({ items });
  })
);

router.get(
  '/calendario',
  requireDespacho,
  asyncHandler(async (_req, res) => {
    const calendario = await despachoStore.getCalendario();
    res.json({ calendario });
  })
);

router.put(
  '/calendario',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const calendario = await despachoStore.setCalendario(req.body?.calendario);
    res.json({ calendario });
  })
);

router.post(
  '/pedidos/:id/zona',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const pedido = await despachoStore.asignarZona(req.params.id, req.body?.zona || '');
    res.json({ pedido });
  })
);

router.get(
  '/reporte',
  requireDespacho,
  asyncHandler(async (req, res) => {
    const data = await despachoStore.reporteDespacho({
      desde: req.query.desde || null,
      hasta: req.query.hasta || null,
      zona: req.query.zona || null
    });
    res.json(data);
  })
);

export default router;
