import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { pool } from '../db.js';
import { store } from '../store/index.js';
import { opsStore } from '../store/operations.js';
import {
  SESSION_COOKIE,
  leerCookie,
  sesionVigente,
  userKey,
  hashToken,
  tocarActividad,
  reauthReciente
} from '../auth/session.js';

// El JWT de acceso es corto (15 min) y NO es la única fuente de verdad:
// cada petición se valida contra app_auth_sessions (revocación, expiración,
// tope absoluto). La cookie HttpOnly `aruca_sid` permite recuperar la sesión
// al reabrir el navegador o la PWA.
export const ACCESS_TTL = '15m';

export function signToken(user, jti, extra = {}) {
  return jwt.sign(
    {
      sub: user.id,
      scope: 'ventas',
      rol: user.rol,
      nombre: user.nombre,
      usuario: user.usuario,
      jti,
      typ: 'access',
      ...extra
    },
    config.jwtSecret,
    { expiresIn: ACCESS_TTL }
  );
}

export function signOpsToken(operario, jti, extra = {}) {
  return jwt.sign(
    {
      sub: operario.id,
      scope: 'operaciones',
      rol: operario.rol,
      nombre: operario.nombre,
      email: operario.email,
      jti,
      typ: 'access',
      ...extra
    },
    config.opsJwtSecret,
    { expiresIn: ACCESS_TTL }
  );
}

function bearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

// Resuelve la sesión a partir del Bearer (JWT) o, si no hay JWT válido, de la
// cookie de sesión. Devuelve { jti, viaCookie } o null.
export async function resolverJti(req, secret) {
  const token = bearer(req);
  if (token) {
    try {
      const payload = jwt.verify(token, secret);
      if (payload.typ === 'access' && payload.jti) return { jti: payload.jti, viaCookie: false };
    } catch {
      // token expirado → intentamos la cookie
    }
  }
  if (!pool) return null;
  const cookie = leerCookie(req, SESSION_COOKIE);
  if (!cookie) return null;

  // 1) cookie = jti de una sesión existente
  const s = await pool
    .query(
      `select jti from app_auth_sessions
        where jti = $1 and revoked_at is null
          and expires_at > now() and absolute_expires_at > now()
        limit 1`,
      [cookie]
    )
    .catch(() => ({ rows: [] }));
  if (s.rows[0]) return { jti: cookie, viaCookie: true };

  // 2) cookie = token de dispositivo persistente ("Mantener sesión iniciada")
  const d = await pool
    .query(
      `select id, expires_at from app_auth_devices
        where token_hash = $1 and revoked_at is null
        limit 1`,
      [hashToken(cookie)]
    )
    .catch(() => ({ rows: [] }));
  if (!d.rows[0] || new Date(d.rows[0].expires_at).getTime() <= Date.now()) return null;

  const sess = await pool
    .query(
      `select jti from app_auth_sessions
        where device_id = $1 and revoked_at is null
          and expires_at > now() and absolute_expires_at > now()
        order by created_at desc limit 1`,
      [d.rows[0].id]
    )
    .catch(() => ({ rows: [] }));
  return sess.rows[0] ? { jti: sess.rows[0].jti, viaCookie: true } : null;
}

// Valida la sesión y devuelve el user_key al que pertenece. El caller decide
// el scope y el usuario; aquí solo se comprueba vigencia.
async function sesionYUsuario(req, secret) {
  const r = await resolverJti(req, secret);
  if (!r) return null;
  const { rows } = await pool
    .query(
      `select user_key, method, persistent, created_at, expires_at,
              absolute_expires_at, device_id
         from app_auth_sessions
        where jti = $1 limit 1`,
      [r.jti]
    )
    .catch(() => ({ rows: [] }));
  const s = rows[0];
  if (!s) return null;
  const vigente = await sesionVigente(r.jti, s.user_key);
  if (!vigente) return null;
  return {
    jti: r.jti,
    userKey: s.user_key,
    viaCookie: r.viaCookie,
    persistent: s.persistent === true,
    method: s.method,
    session: vigente
  };
}

// Middleware de ventas (A2 Pedidos).
export async function requireAuth(req, res, next) {
  try {
    const ses = await sesionYUsuario(req, config.jwtSecret);
    if (!ses) return res.status(401).json({ error: 'Sesión expirada, vuelve a iniciar sesión' });
    if (!ses.userKey.startsWith('ventas:')) {
      return res.status(401).json({ error: 'Token no válido para ventas' });
    }
    const userId = Number(ses.userKey.split(':')[1]);
    const user = await store.getUserById(userId);
    if (!user || !user.activo) {
      return res.status(401).json({ error: 'Sesión inválida o usuario inactivo' });
    }
    req.user = { id: user.id, nombre: user.nombre, usuario: user.usuario, rol: user.rol };
    req.auth = { jti: ses.jti, userKey: ses.userKey, persistent: ses.persistent, method: ses.method, session: ses.session, viaCookie: ses.viaCookie };
    tocarActividad(ses.userKey);
    next();
  } catch {
    res.status(401).json({ error: 'Sesión expirada, vuelve a iniciar sesión' });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.rol !== 'admin') {
    return res.status(403).json({ error: 'Requiere permisos de administrador' });
  }
  next();
}

// Reautenticación reciente obligatoria (operaciones sensibles: gestionar
// passkeys, cambiar contraseña, cerrar otras sesiones, logout-all).
export async function requireReauth(req, res, next) {
  try {
    const ok = await reauthReciente(req.auth?.jti);
    if (!ok) {
      return res.status(403).json({
        error: 'Se requiere confirmar tu identidad nuevamente',
        code: 'REAUTH_REQUIRED'
      });
    }
    next();
  } catch {
    res.status(403).json({
      error: 'Se requiere confirmar tu identidad nuevamente',
      code: 'REAUTH_REQUIRED'
    });
  }
}

// Middleware de operaciones (almacén + despacho). Se coloca antes de los
// routers de operaciones para fijar req.operario.
export async function requireOpsAuth(req, res, next) {
  try {
    const ses = await sesionYUsuario(req, config.opsJwtSecret);
    if (!ses) return res.status(401).json({ error: 'Sesión expirada, vuelve a iniciar sesión' });
    if (!ses.userKey.startsWith('ops:')) {
      return res.status(401).json({ error: 'Sesión de operaciones inválida' });
    }
    const id = Number(ses.userKey.split(':')[1]);
    const operario = await opsStore.findById(id);
    if (!operario || !operario.activo) {
      return res.status(401).json({ error: 'Sesión inválida o usuario inactivo' });
    }
    req.operario = operario;
    req.auth = { jti: ses.jti, userKey: ses.userKey, persistent: ses.persistent, method: ses.method, session: ses.session, viaCookie: ses.viaCookie };
    tocarActividad(ses.userKey);
    next();
  } catch {
    res.status(401).json({ error: 'Sesión expirada, vuelve a iniciar sesión' });
  }
}

export function requireJefe(req, res, next) {
  if (req.operario?.rol !== 'jefe') {
    return res.status(403).json({ error: 'Requiere permisos de jefe de almacén' });
  }
  next();
}
