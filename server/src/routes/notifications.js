import { Router } from 'express';
import { config } from '../config.js';
import { pool } from '../db.js';
import { resolverJti } from '../middleware/auth.js';
import { sesionVigente } from '../auth/session.js';
import { asyncHandler, ApiError } from '../middleware/errors.js';
import { opsStore } from '../store/operations.js';
import { store } from '../store/index.js';
import {
  listarNotificaciones,
  contarNoLeidas,
  marcarLeida,
  marcarTodasLeidas,
  registrarDispositivo,
  bajaDispositivo,
  obtenerPrefsPush,
  guardarPrefsPush,
  enviarPrueba,
  initFcm,
  pushDisponible
} from '../notifications/service.js';

const router = Router();

// Acepta sesión de ventas o de operaciones/despacho (misma capa de sesiones que
// el resto de la app) y deja req.userKey = 'ventas:<id>' | 'ops:<id>'.
async function requireCualquierSesion(req, res, next) {
  try {
    for (const secret of [config.opsJwtSecret, config.jwtSecret]) {
      const r = await resolverJti(req, secret);
      if (!r) continue;
      const { rows } = await pool
        .query('select user_key from app_auth_sessions where jti = $1', [r.jti])
        .catch(() => ({ rows: [] }));
      const key = rows[0]?.user_key;
      if (!key) continue;
      const vigente = await sesionVigente(r.jti, key);
      if (!vigente) continue;
      // La sesión de ventas va con JWT_SECRET; la de ops con OPS_JWT_SECRET.
      if (key.startsWith('ventas:') && secret !== config.jwtSecret) continue;
      if (key.startsWith('ops:') && secret !== config.opsJwtSecret) continue;

      if (key.startsWith('ventas:')) {
        const u = await store.getUserById(Number(key.split(':')[1]));
        if (!u || !u.activo) continue;
      } else {
        const o = await opsStore.findById(Number(key.split(':')[1]));
        if (!o || !o.activo) continue;
      }
      req.userKey = key;
      req.auth = { jti: r.jti, userKey: key };
      return next();
    }
    return res.status(401).json({ error: 'Sesión no válida' });
  } catch {
    return res.status(401).json({ error: 'Sesión no válida' });
  }
}

router.use(requireCualquierSesion);

// ---------- Campana ----------
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const items = await listarNotificaciones(req.userKey);
    res.json({ items, unread: items.filter((i) => !i.read).length });
  })
);

router.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    res.json({ unread: await contarNoLeidas(req.userKey) });
  })
);

router.post(
  '/:id/read',
  asyncHandler(async (req, res) => {
    await marcarLeida(req.userKey, Number(req.params.id));
    res.json({ ok: true, unread: await contarNoLeidas(req.userKey) });
  })
);

router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    await marcarTodasLeidas(req.userKey);
    res.json({ ok: true, unread: 0 });
  })
);

// ---------- Dispositivos push ----------
router.post(
  '/devices',
  asyncHandler(async (req, res) => {
    const { registration_id, device_type, platform } = req.body || {};
    if (!registration_id) throw new ApiError(400, 'registration_id obligatorio');
    await registrarDispositivo(req.userKey, {
      registrationId: registration_id,
      deviceType: device_type || 'web',
      platform,
      userAgent: req.headers['user-agent']
    });
    await guardarPrefsPush(req.userKey, true);
    res.json({ ok: true });
  })
);

router.delete(
  '/devices/:registrationId',
  asyncHandler(async (req, res) => {
    await bajaDispositivo(req.userKey, req.params.registrationId);
    res.json({ ok: true });
  })
);

// ---------- Preferencias push y prueba ----------
router.get(
  '/push/prefs',
  asyncHandler(async (req, res) => {
    if (!pushDisponible()) await initFcm().catch(() => {});
    res.json(await obtenerPrefsPush(req.userKey));
  })
);

router.put(
  '/push/prefs',
  asyncHandler(async (req, res) => {
    const enabled = req.body?.enabled === true;
    const prefs = await guardarPrefsPush(req.userKey, enabled);
    if (!enabled) {
      await pool
        .query(
          'update app_push_devices set active = false, updated_at = now() where user_key = $1',
          [req.userKey]
        )
        .catch(() => {});
    }
    res.json({ ok: true, ...prefs });
  })
);

router.post(
  '/push/test',
  asyncHandler(async (req, res) => {
    await enviarPrueba(req.userKey);
    res.json({ ok: true });
  })
);

export default router;
