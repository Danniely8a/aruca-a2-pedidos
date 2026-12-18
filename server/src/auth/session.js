import crypto from 'node:crypto';
import { pool } from '../db.js';
import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Configuración de la capa de sesiones (compartida por ventas y operaciones)
// ---------------------------------------------------------------------------
export const SESSION_COOKIE = config.sessionCookieName; // 'aruca_sid'
export const SESSION_TTL_DAYS = config.sessionTtlDays; // 30 días "mantener sesión"
export const SESSION_SHORT_HOURS = config.sessionShortHours; // 12 h si no marca "mantener"
export const SESSION_ABSOLUTE_DAYS = config.sessionAbsoluteDays; // tope absoluto (60 días)

const ahora = () => new Date();
const masDias = (d, dias) => new Date(d.getTime() + dias * 24 * 60 * 60 * 1000);
const masHoras = (d, horas) => new Date(d.getTime() + horas * 60 * 60 * 1000);

export const hashToken = (token) =>
  crypto.createHash('sha256').update(String(token)).digest('hex');

export const nuevoToken = () => crypto.randomBytes(32).toString('base64url');

// `user_key` identifica al usuario de forma única entre todos los módulos.
export const userKey = (scope, id) => `${scope}:${id}`;
export const parseUserKey = (key) => {
  const i = String(key || '').indexOf(':');
  if (i < 0) return null;
  return { scope: key.slice(0, i), id: Number(key.slice(i + 1)) };
};

const userAgent = (req) => String(req.headers['user-agent'] || '').slice(0, 300) || null;
const ipCliente = (req) => {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (fwd || req.socket?.remoteAddress || '').slice(0, 100) || null;
};

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------
const cookieBase = (req) => ({
  httpOnly: true,
  secure: req.secure || req.headers['x-forwarded-proto'] === 'https' || config.cookieSecure,
  // El frontend y la API se sirven en el mismo origen (Express sirve el build),
  // por lo que SameSite=Lax es seguro y compatible con la navegación normal.
  sameSite: 'lax',
  path: '/'
});

export function setSessionCookie(req, res, token, persistent, expiresAt) {
  res.cookie(SESSION_COOKIE, token, {
    ...cookieBase(req),
    ...(persistent && expiresAt ? { expires: new Date(expiresAt) } : {})
  });
}

export function clearSessionCookie(req, res) {
  res.clearCookie(SESSION_COOKIE, cookieBase(req));
}

export function leerCookie(req, nombre) {
  const raw = req.headers.cookie || '';
  for (const parte of raw.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nombre) {
      try {
        return decodeURIComponent(parte.slice(i + 1).trim());
      } catch {
        return parte.slice(i + 1).trim();
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Dispositivos persistentes ("Mantener sesión iniciada")
// Un registro por navegador/PWA. El token vive en una cookie HttpOnly.
// ---------------------------------------------------------------------------
export async function crearDispositivo(req, userKeyStr) {
  const token = nuevoToken();
  const expiresAt = masDias(ahora(), SESSION_TTL_DAYS);
  const { rows } = await pool.query(
    `insert into app_auth_devices (user_key, token_hash, user_agent, ip, expires_at)
     values ($1, $2, $3, $4, $5)
     returning id, expires_at`,
    [userKeyStr, hashToken(token), userAgent(req), ipCliente(req), expiresAt]
  );
  return { id: Number(rows[0].id), token, expiresAt: rows[0].expires_at };
}

export async function buscarDispositivo(req, token) {
  if (!token) return null;
  const { rows } = await pool.query(
    `select id, user_key, expires_at, revoked_at, last_seen_at
       from app_auth_devices
      where token_hash = $1
      limit 1`,
    [hashToken(token)]
  );
  const d = rows[0];
  if (!d) return null;
  if (d.revoked_at) return null;
  if (new Date(d.expires_at).getTime() <= Date.now()) return null;
  // Renovación deslizante: al usarlo se amplía la expiración hasta el tope absoluto.
  // Para no escribir en cada petición, se renueva solo si pasaron > 1 hora.
  const last = d.last_seen_at ? new Date(d.last_seen_at).getTime() : 0;
  if (Date.now() - last > 60 * 60 * 1000) {
    const nuevo = new Date(
      Math.min(
        masDias(ahora(), SESSION_TTL_DAYS).getTime(),
        new Date(d.expires_at).getTime() + 24 * 60 * 60 * 1000
      )
    );
    await pool
      .query(
        `update app_auth_devices set last_seen_at = now(), expires_at = $2 where id = $1`,
        [d.id, nuevo]
      )
      .catch(() => {});
  }
  return { id: Number(d.id), userKey: d.user_key, expiresAt: d.expires_at };
}

export async function revocarDispositivoPorToken(token, motivo = 'logout') {
  if (!token) return;
  await pool.query(
    `update app_auth_devices set revoked_at = now()
      where token_hash = $1 and revoked_at is null`,
    [hashToken(token)]
  );
}

// ---------------------------------------------------------------------------
// Sesiones (registro en BD validado en cada petición; jti va en el JWT)
// ---------------------------------------------------------------------------
export async function crearSesion({
  req,
  userKeyStr,
  method,
  persistent,
  deviceId = null,
  rol = null
}) {
  const jti = crypto.randomUUID();
  const createdAt = ahora();
  // Duración persistente: 30 días por defecto; ajustable por rol mediante
  // SESSION_TTL_DAYS_BY_ROLE (p. ej. admin=7,vendedor=30).
  const diasRol = rol && config.sessionTtlByRole?.[rol];
  const ttlDias = Number.isFinite(diasRol) && diasRol > 0 ? diasRol : SESSION_TTL_DAYS;
  // Con "mantener sesión": expira en ttlDias, renovable hasta el tope absoluto.
  // Sin "mantener": 12 horas (la sesión muere al cerrar el navegador, pero el
  // servidor también la expira).
  const expiresAt = persistent
    ? masDias(createdAt, ttlDias)
    : masHoras(createdAt, SESSION_SHORT_HOURS);
  const absolute = masDias(createdAt, SESSION_ABSOLUTE_DAYS);

  await pool.query(
    `insert into app_auth_sessions
       (jti, user_key, device_id, method, user_agent, ip, persistent,
        expires_at, absolute_expires_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      jti,
      userKeyStr,
      deviceId,
      method,
      userAgent(req),
      ipCliente(req),
      persistent,
      expiresAt,
      absolute
    ]
  );
  return { jti, expiresAt, absoluteExpiresAt: absolute, persistent };
}

// Valida la sesión: existe, no revocada, no expirada, dentro del tope absoluto
// y el usuario sigue activo (lo comprueba el middleware de cada módulo).
export async function sesionVigente(jti, userKeyStr) {
  if (!jti) return null;
  const { rows } = await pool.query(
    `select jti, user_key, device_id, method, persistent, created_at,
            last_seen_at, expires_at, absolute_expires_at, revoked_at
       from app_auth_sessions
      where jti = $1 and user_key = $2
      limit 1`,
    [jti, userKeyStr]
  );
  const s = rows[0];
  if (!s) return null;
  if (s.revoked_at) return null;
  const t = Date.now();
  if (new Date(s.expires_at).getTime() <= t) return null;
  if (new Date(s.absolute_expires_at).getTime() <= t) return null;
  // Renovación deslizante al uso (se escribe como mucho una vez por hora).
  const last = new Date(s.last_seen_at).getTime();
  if (t - last > 60 * 60 * 1000) {
    const nuevoExp = s.persistent
      ? new Date(
          Math.min(
            masDias(ahora(), SESSION_TTL_DAYS).getTime(),
            new Date(s.absolute_expires_at).getTime()
          )
        )
      : new Date(s.expires_at);
    await pool
      .query(
        `update app_auth_sessions set last_seen_at = now(), expires_at = $2 where jti = $1`,
        [s.jti, nuevoExp]
      )
      .catch(() => {});
  }
  return s;
}

export async function revocarSesion(jti, motivo = 'logout') {
  if (!jti) return;
  await pool.query(
    `update app_auth_sessions
        set revoked_at = now(), revoked_reason = $2
      where jti = $1 and revoked_at is null`,
    [jti, motivo]
  );
}

export async function revocarTodasSesiones(userKeyStr, motivo = 'logout-all', exceptoJti = null) {
  await pool.query(
    `update app_auth_sessions
        set revoked_at = now(), revoked_reason = $2
      where user_key = $1 and revoked_at is null
        and ($3::text is null or jti <> $3)`,
    [userKeyStr, motivo, exceptoJti]
  );
  await pool.query(
    `update app_auth_devices
        set revoked_at = now()
      where user_key = $1 and revoked_at is null`,
    [userKeyStr]
  );
}

export async function listarSesiones(userKeyStr, jtiActual) {
  const { rows } = await pool.query(
    `select s.jti, s.method, s.user_agent, s.ip, s.persistent, s.created_at,
            s.last_seen_at, s.expires_at, s.absolute_expires_at,
            (s.jti = $2) as actual
       from app_auth_sessions s
      where s.user_key = $1
        and s.revoked_at is null
        and s.expires_at > now()
        and s.absolute_expires_at > now()
      order by s.last_seen_at desc nulls last`,
    [userKeyStr, jtiActual]
  );
  return rows.map((r) => ({
    id: r.jti,
    method: r.method,
    actual: r.actual === true,
    persistent: r.persistent === true,
    user_agent: r.user_agent,
    ip: r.ip,
    created_at: r.created_at,
    last_seen_at: r.last_seen_at,
    expires_at: r.expires_at
  }));
}

export async function revocarSesionDeUsuario(userKeyStr, jti) {
  const { rowCount } = await pool.query(
    `update app_auth_sessions
        set revoked_at = now(), revoked_reason = 'revocada-por-usuario'
      where jti = $1 and user_key = $2 and revoked_at is null`,
    [jti, userKeyStr]
  );
  return rowCount > 0;
}

// ---------------------------------------------------------------------------
// Reautenticación (step-up) para operaciones sensibles
// ---------------------------------------------------------------------------
export const REAUTH_VALIDA_MINUTOS = config.reauthValidMinutes;

export async function marcarReauth(jti) {
  await pool.query(
    `insert into app_auth_reauth (jti, verified_at) values ($1, now())
     on conflict (jti) do update set verified_at = now()`,
    [jti]
  );
}

export async function reauthReciente(jti) {
  if (!jti) return false;
  const { rows } = await pool.query(
    `select 1 from app_auth_reauth
      where jti = $1 and verified_at > now() - ($2 || ' minutes')::interval`,
    [jti, String(REAUTH_VALIDA_MINUTOS)]
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Preferencias por usuario: "Mantener sesión iniciada" y bloqueo de la app.
// ---------------------------------------------------------------------------
export const LOCK_MODES = ['off', 'reopen', '1m', '5m', '15m'];
export const LOCK_MINUTOS = { off: 0, reopen: 0, '1m': 1, '5m': 5, '15m': 15 };

export async function obtenerPrefs(userKeyStr) {
  const { rows } = await pool.query(
    `select remember, lock_mode, last_active_at, last_unlock_at
       from app_auth_prefs where user_key = $1`,
    [userKeyStr]
  );
  const r = rows[0];
  return {
    remember: r?.remember === true,
    lock_mode: r?.lock_mode || 'off',
    last_active_at: r?.last_active_at || null,
    last_unlock_at: r?.last_unlock_at || null
  };
}

export async function guardarPrefs(userKeyStr, cambios) {
  const actual = await obtenerPrefs(userKeyStr);
  const remember = cambios.remember === undefined ? actual.remember : cambios.remember === true;
  const lockMode =
    cambios.lock_mode === undefined
      ? actual.lock_mode
      : LOCK_MODES.includes(cambios.lock_mode)
        ? cambios.lock_mode
        : actual.lock_mode;
  await pool.query(
    `insert into app_auth_prefs (user_key, remember, lock_mode, updated_at)
     values ($1, $2, $3, now())
     on conflict (user_key) do update
       set remember = excluded.remember,
           lock_mode = excluded.lock_mode,
           updated_at = now()`,
    [userKeyStr, remember, lockMode]
  );
  return { remember, lock_mode: lockMode };
}

export async function tocarActividad(userKeyStr) {
  await pool
    .query(
      `insert into app_auth_prefs (user_key, last_active_at, updated_at)
       values ($1, now(), now())
       on conflict (user_key) do update set last_active_at = now()`,
      [userKeyStr]
    )
    .catch(() => {});
}

export async function marcarDesbloqueo(userKeyStr) {
  await pool
    .query(
      `insert into app_auth_prefs (user_key, last_unlock_at, last_active_at, updated_at)
       values ($1, now(), now(), now())
       on conflict (user_key) do update
         set last_unlock_at = now(), last_active_at = now()`,
      [userKeyStr]
    )
    .catch(() => {});
}

// ---------------------------------------------------------------------------
// Rate limiting de login (ventana de 15 minutos)
// ---------------------------------------------------------------------------
const VENTANA_MIN = 15;
const MAX_INTENTOS = config.loginMaxAttempts;

export async function bloqueoLogin(clave) {
  const { rows } = await pool.query(
    `select intentos, bloqueado_hasta from app_auth_rate where clave = $1`,
    [clave]
  );
  const r = rows[0];
  if (!r) return { bloqueado: false, restantes: MAX_INTENTOS };
  if (r.bloqueado_hasta && new Date(r.bloqueado_hasta).getTime() > Date.now()) {
    const seg = Math.ceil((new Date(r.bloqueado_hasta).getTime() - Date.now()) / 1000);
    return { bloqueado: true, esperaSegundos: seg, restantes: 0 };
  }
  const restantes = Math.max(0, MAX_INTENTOS - Number(r.intentos || 0));
  return { bloqueado: false, restantes };
}

export async function registrarFallido(clave) {
  const { rows } = await pool.query(
    `insert into app_auth_rate (clave, intentos, actualizado_en)
     values ($1, 1, now())
     on conflict (clave) do update
       set intentos = case
             when app_auth_rate.actualizado_en < now() - ($2 || ' minutes')::interval then 1
             else app_auth_rate.intentos + 1
           end,
           bloqueado_hasta = case
             when (case
                     when app_auth_rate.actualizado_en < now() - ($2 || ' minutes')::interval then 1
                     else app_auth_rate.intentos + 1
                   end) >= $3
             then now() + ($2 || ' minutes')::interval
             else null
           end,
           actualizado_en = now()
     returning intentos, bloqueado_hasta`,
    [clave, String(VENTANA_MIN), MAX_INTENTOS]
  );
  return rows[0];
}

export async function limpiarFallidos(clave) {
  await pool.query('delete from app_auth_rate where clave = $1', [clave]).catch(() => {});
}

export const claveRate = (email, req) => {
  const mail = String(email || '').trim().toLowerCase().slice(0, 200);
  const ip = ipCliente(req) || 'sin-ip';
  return `login:${mail}:${ip}`;
};

// Chicos helpers para no exponer datos de sistema
export const cookieSegura = (req) =>
  Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https' || config.cookieSecure);
