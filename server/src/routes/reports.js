import { Router } from 'express';
import { store } from '../store/index.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler, ApiError } from '../middleware/errors.js';

const router = Router();
router.use(requireAuth);

const fecha = (valor) => {
  if (!valor) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

router.get(
  '/reportes',
  asyncHandler(async (req, res) => {
    const desde = fecha(req.query.desde);
    const hasta = fecha(req.query.hasta);

    if (!desde || !hasta) {
      throw new ApiError(400, 'Indica una fecha desde y una fecha hasta válidas');
    }
    if (new Date(desde) > new Date(hasta)) {
      throw new ApiError(400, 'La fecha desde no puede ser mayor que la fecha hasta');
    }

    const vendedorId = req.user.rol === 'admin' ? null : req.user.id;
    const tipoRaw = req.query.tipo;
    const tipo =
      tipoRaw === 'todos'
        ? null
        : Number(tipoRaw) === 9
          ? 9
          : Number(tipoRaw) === 10
            ? 10
            : 10;
    const reporte = await store.reportes({ desde, hasta, vendedorId, tipo });
    const empresa = await store.getCompany();
    res.json({ ...reporte, empresa });
  })
);

router.get(
  '/reportes/corte',
  asyncHandler(async (req, res) => {
    const vendedorId = req.user.rol === 'admin' ? null : req.user.id;
    const corte = await store.corteTurnos({
      fecha: req.query.fecha,
      desde: req.query.desde,
      hasta: req.query.hasta,
      vendedorId
    });
    res.json(corte);
  })
);

export default router;
