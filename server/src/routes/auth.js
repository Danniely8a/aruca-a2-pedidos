import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { generateRegistrationOptions, generateAuthenticationOptions } from '@simplewebauthn/server';
import { ensureAppSchema, pool } from '../db.js';
import { config } from '../config.js';
import { store } from '../store/index.js';
import { opsStore } from '../store/operations.js';
import { settingsStore } from '../store/settings.js';
import {
  signToken,
  signOpsToken,
  requireAuth,
  requireOpsAuth,
  resolverJti
} from '../middleware/auth.js';
import { asyncHandler, ApiError } from '../middleware/errors.js';
import { bajaDispositivosDeUsuario } from '../notifications/service.js';
import {
  SESSION_COOKIE,
  LOCK_MODES,
  clearSessionCookie,
  leerCookie,
  crearDispositivo,
  revocarDispositivoPorToken,
  crearSesion,
  revocarSesion,
  revocarTodasSesiones,
  listarSesiones,
  revocarSesionDeUsuario,
  marcarReauth,
  reauthReciente,
  obtenerPrefs,
  guardarPrefs,
  marcarDesbloqueo,
  bloqueoLogin,
  registrarFallido,
  limpiarFallidos,
  claveRate,
  sesionVigente,
  userKey,
  tocarActividad
} from '../auth/session.js';
import {
  webauthnConfig,
  verificarRegistro,
  verificarLogin,
  consumirChallenge,
  guardarChallenge,
  passkeysParaCredenciales,
  listarPasskeys,
  tienePasskeys,
  guardarPasskey,
  buscarPasskeyPorCredencial,
  revocarPasskey
} from '../auth/passkeys.js';
import {
  resolverUsuario,
  publicUser,
  modulosDeUsuario,
  puedeUsarModulo,
  loginVentas,
  loginOperaciones
} from '../auth/identity.js';
const router = Router();

// Helpers ---------------------------------------------------------------------
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const bool = (v) => v === true || v === 'true' || v === 1 || v === '1';
const intId = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const MODULOS = ['ventas', 'operaciones', 'despacho'];

const cookieBase = (req) => ({
  httpOnly: true,
  secure: req.secure || req.headers['x-forwarded-proto'] === 'https' || config.cookieSecure,
  sameSite: 'lax',
  path: '/'
});

const userDelModulo = (user, modulo) => ({
  ...publicUser(user),
  modulo,
  modulos: modulosDeUsuario(user)
});

// Fija la cookie de sesión: persistente (token de dispositivo, 30 días) o de
// sesión de navegador (jti, sin `expires`).
function fijarCookie(req, res, ses, deviceToken) {
  const base = cookieBase(req);
  if (deviceToken) {
    res.cookie(SESSION_COOKIE, deviceToken, {
      ...base,
      expires: new Date(ses.absoluteExpiresAt)
    });
  } else {
    res.cookie(SESSION_COOKIE, ses.jti, base);
  }
}

// Recupera la sesión actual desde JWT (de cualquiera de los dos ámbitos) o la
// cookie de sesión. Devuelve { jti, userKey, user, session } o null.
async function sesionActual(req) {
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
    const user = await resolverUsuario(key);
    if (!user) continue;
    return { jti: r.jti, userKey: key, user, session: vigente };
  }
  return null;
}

// Verifica la contraseña del usuario dueño de la sesión.
async function verificarPasswordActual(user, password) {
  if (!password) return false;
  if (user.scope === 'ventas') {
    const ok = await loginVentas(user.usuario, String(password));
    return Boolean(ok && Number(ok.id) === Number(user.id));
  }
  const ok = await loginOperaciones(user.email, String(password));
  return Boolean(ok && Number(ok.id) === Number(user.id));
}

function decodeChallenge(response) {
  try {
    const clientData = JSON.parse(
      Buffer.from(response?.response?.clientDataJSON || '', 'base64url').toString('utf8')
    );
    return clientData.challenge || null;
  } catch {
    return null;
  }
}

function nombreDispositivo(req) {
  const ua = String(req.headers['user-agent'] || '');
  if (/iphone|ipad|ipod/i.test(ua)) return 'iPhone / iPad';
  if (/android/i.test(ua)) return 'Android';
  if (/macintosh|mac os/i.test(ua)) return 'Mac';
  if (/windows/i.test(ua)) return 'Windows';
  if (/linux/i.test(ua)) return 'Linux';
  return 'Dispositivo';
}

// Valida usuario+contraseña contra el ámbito que corresponda.
async function autenticarPassword(modulo, login, password) {
  if (modulo === 'ventas') return loginVentas(login, password);
  return loginOperaciones(login, password);
}

// ---------------------------------------------------------------------------
// POST /api/auth/login  { usuario | email, password, modulo, persistent }
// ---------------------------------------------------------------------------
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const login = str(body.usuario || body.email || body.login);
    const password = body.password === undefined ? '' : String(body.password);
    const modulo = MODULOS.includes(body.modulo) ? body.modulo : 'ventas';
    const persistent = bool(body.persistent ?? body.remember);

    if (!login || !password) throw new ApiError(400, 'Usuario y contraseña son obligatorios');

    await ensureAppSchema().catch(() => {});
    if (modulo !== 'ventas') {
      await opsStore.ensureBootstrapChief().catch(() => {});
      await opsStore.ensureBootstrapDespacho().catch(() => {});
    }

    const clave = claveRate(login, req);
    const bl = await bloqueoLogin(clave).catch(() => ({ bloqueado: false }));
    if (bl.bloqueado) {
      throw new ApiError(
        429,
        `Demasiados intentos. Intenta de nuevo en ${Math.ceil((bl.esperaSegundos || 60) / 60)} min.`
      );
    }

    const user = await autenticarPassword(modulo, login, password);
    if (!user) {
      await registrarFallido(clave).catch(() => {});
      throw new ApiError(401, 'Usuario o contraseña incorrectos');
    }
    if (modulo !== 'ventas' && !puedeUsarModulo(user, modulo)) {
      throw new ApiError(403, 'Este usuario no tiene acceso a este módulo');
    }
    await limpiarFallidos(clave).catch(() => {});

    const uk = userKey(user.scope === 'ventas' ? 'ventas' : 'ops', user.id);
    const previa = leerCookie(req, SESSION_COOKIE);
    if (previa) await revocarDispositivoPorToken(previa, 'reemplazado').catch(() => {});

    let deviceId = null;
    let deviceToken = null;
    if (persistent) {
      const dev = await crearDispositivo(req, uk);
      deviceId = dev.id;
      deviceToken = dev.token;
    }
    await guardarPrefs(uk, { remember: persistent }).catch(() => {});

    const ses = await crearSesion({ req, userKeyStr: uk, method: 'password', persistent, deviceId, rol: user.rol });
    fijarCookie(req, res, ses, deviceToken);
    const token = user.scope === 'ventas' ? signToken(user, ses.jti) : signOpsToken(user, ses.jti);
    // La contraseña se acaba de verificar: cuenta como reautenticación reciente
    // (permite, p. ej., activar el acceso rápido justo tras el primer login).
    await marcarReauth(ses.jti).catch(() => {});

    const prefs = await obtenerPrefs(uk).catch(() => ({ lock_mode: 'off' }));
    const hasPasskey = await tienePasskeys(uk).catch(() => false);

    res.json({
      token,
      user: userDelModulo(user, modulo),
      persistent,
      expiresAt: ses.expiresAt,
      absoluteExpiresAt: ses.absoluteExpiresAt,
      lock_mode: prefs.lock_mode,
      hasPasskey
    });
  })
);

// ---------------------------------------------------------------------------
// GET /api/auth/session  → recupera la sesión al reabrir navegador/PWA
// ---------------------------------------------------------------------------
router.get(
  '/session',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) return res.json({ authenticated: false });
    const pref = await obtenerPrefs(ses.userKey).catch(() => ({ lock_mode: 'off' }));
    const hasPasskey = await tienePasskeys(ses.userKey).catch(() => false);
    tocarActividad(ses.userKey);
    res.json({
      authenticated: true,
      user: publicUser(ses.user),
      modulos: modulosDeUsuario(ses.user),
      hasPasskey,
      lock_mode: pref.lock_mode,
      last_unlock_at: pref.last_unlock_at,
      persistent: ses.session.persistent === true,
      method: ses.session.method,
      expiresAt: ses.session.expires_at,
      // JWT corto (15 min) para el cliente; la fuente de verdad es la cookie.
      token: ses.user.scope === 'ventas' ? signToken(ses.user, ses.jti) : signOpsToken(ses.user, ses.jti)
    });
  })
);

// ---------------------------------------------------------------------------
// POST /api/auth/logout
// ---------------------------------------------------------------------------
router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (ses) await revocarSesion(ses.jti, 'logout').catch(() => {});
    // Al cerrar sesión se desvinculan los dispositivos push del usuario para
    // que el navegador no siga recibiendo notificaciones de esta cuenta.
    if (ses?.userKey) {
      await bajaDispositivosDeUsuario(ses.userKey).catch(() => {});
    }
    const cookie = leerCookie(req, SESSION_COOKIE);
    if (cookie) await revocarDispositivoPorToken(cookie, 'logout').catch(() => {});
    clearSessionCookie(req, res);
    res.json({ ok: true });
  })
);

// /me de ventas (compatibilidad)
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => res.json({ user: req.user }))
);

router.get(
  '/operaciones/me',
  requireOpsAuth,
  asyncHandler(async (req, res) => res.json({ user: req.operario }))
);

// ---------------------------------------------------------------------------
// Reautenticación (step-up): contraseña o passkey
// ---------------------------------------------------------------------------
async function validarReautenticacion(req, ses, body) {
  if (body.password) {
    return verificarPasswordActual(ses.user, body.password);
  }
  if (body.response?.id) {
    const { rpID, expectedOrigin } = webauthnConfig(req);
    const challenge = decodeChallenge(body.response);
    if (!challenge) return false;
    const consum = await consumirChallenge(challenge, 'stepup', ses.userKey);
    if (!consum) return false;
    const v = await verificarLogin({ response: body.response, expectedChallenge: challenge, rpID, expectedOrigin });
    return v.ok && v.userKey === ses.userKey;
  }
  return false;
}

router.post(
  '/reauthenticate',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    const ok = await validarReautenticacion(req, ses, req.body || {});
    if (!ok) throw new ApiError(401, 'No se pudo confirmar tu identidad');
    await marcarReauth(ses.jti);
    res.json({ ok: true, validMinutes: config.reauthValidMinutes });
  })
);

// ---------------------------------------------------------------------------
// Preferencias: "Mantener sesión iniciada" y bloqueo de la aplicación
// ---------------------------------------------------------------------------
router.get(
  '/prefs',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    const prefs = await obtenerPrefs(ses.userKey);
    res.json({
      remember: prefs.remember,
      lock_mode: prefs.lock_mode,
      lock_modes: LOCK_MODES,
      last_unlock_at: prefs.last_unlock_at
    });
  })
);

router.put(
  '/prefs',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    const body = req.body || {};
    const cambios = {};
    if (body.remember !== undefined) cambios.remember = bool(body.remember);
    if (body.lock_mode !== undefined) {
      if (!LOCK_MODES.includes(body.lock_mode)) throw new ApiError(400, 'Modo de bloqueo inválido');
      cambios.lock_mode = body.lock_mode;
    }
    const prefs = await guardarPrefs(ses.userKey, cambios);
    res.json({ ok: true, ...prefs });
  })
);

// Desbloqueo tras inactividad o al reabrir con bloqueo activo.
router.post(
  '/unlock',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    const ok = await validarReautenticacion(req, ses, req.body || {});
    if (!ok) throw new ApiError(401, 'No se pudo confirmar tu identidad');
    await marcarReauth(ses.jti);
    await marcarDesbloqueo(ses.userKey);
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Passkeys: registro (requiere sesión + reautenticación reciente)
// ---------------------------------------------------------------------------
router.post(
  '/passkeys/register/options',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    if (!(await reauthReciente(ses.jti))) {
      throw new ApiError(403, 'Se requiere confirmar tu identidad nuevamente');
    }
    const { rpID, rpName } = webauthnConfig(req);
    const existentes = await passkeysParaCredenciales(ses.userKey);
    const opts = await generateRegistrationOptions({
      rpName,
      rpID,
      userID: Buffer.from(ses.userKey),
      userName: ses.user.scope === 'ventas' ? ses.user.usuario : ses.user.email,
      userDisplayName: ses.user.nombre || 'Usuario',
      attestationType: 'none',
      excludeCredentials: existentes.map((c) => ({
        id: c.credentialID,
        transports: c.transports
      })),
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' }
    });
    await guardarChallenge({ challenge: opts.challenge, purpose: 'register', userKey: ses.userKey });
    res.json(opts);
  })
);

router.post(
  '/passkeys/register/verify',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    if (!(await reauthReciente(ses.jti))) {
      throw new ApiError(403, 'Se requiere confirmar tu identidad nuevamente');
    }
    const body = req.body || {};
    const response = body.response || body;
    const { rpID, expectedOrigin } = webauthnConfig(req);
    const challenge = decodeChallenge(response);
    if (!challenge) throw new ApiError(400, 'Respuesta inválida');

    const consum = await consumirChallenge(challenge, 'register', ses.userKey);
    if (!consum) throw new ApiError(400, 'Desafío inválido o expirado');

    let info = null;
    try {
      info = await verificarRegistro({ response, expectedChallenge: challenge, rpID, expectedOrigin });
    } catch {
      info = null;
    }
    if (!info) throw new ApiError(400, 'No se pudo verificar el dispositivo');

    const existente = await buscarPasskeyPorCredencial(info.credentialID);
    if (existente && existente.userKey !== ses.userKey) {
      throw new ApiError(409, 'Esta credencial ya está registrada en otra cuenta');
    }

    const deviceName = str(body.device_name).slice(0, 80) || nombreDispositivo(req);
    const id = await guardarPasskey({
      userKey: ses.userKey,
      credentialID: info.credentialID,
      publicKey: info.publicKey,
      counter: info.counter,
      transports: info.transports,
      deviceName,
      backupEligible: info.backupEligible,
      backupState: info.backupState
    });
    res.json({ ok: true, passkey: { id, device_name: deviceName } });
  })
);

// ---------------------------------------------------------------------------
// Passkeys: login (descubrible; opcionalmente con usuario/módulo)
// ---------------------------------------------------------------------------
router.post(
  '/passkeys/login/options',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const modulo = MODULOS.includes(body.modulo) ? body.modulo : 'ventas';
    const { rpID } = webauthnConfig(req);

    // Rate limiting por IP para el flujo de Passkey.
    const clave = `passkey:${(String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'sin-ip')}`;
    const bl = await bloqueoLogin(clave).catch(() => ({ bloqueado: false }));
    if (bl.bloqueado) {
      throw new ApiError(429, 'Demasiados intentos. Intenta de nuevo más tarde.');
    }

    let uk = null;
    const login = str(body.usuario || body.email);
    if (login) {
      if (modulo === 'ventas') {
        const u = await store.findUserByLogin(login);
        if (u) uk = userKey('ventas', u.id);
      } else {
        const o = await opsStore.findByEmail(login);
        if (o) uk = userKey('ops', o.id);
      }
    }

    const allow = uk
      ? (await passkeysParaCredenciales(uk)).map((c) => ({
          id: c.credentialID,
          transports: c.transports
        }))
      : [];

    const opts = await generateAuthenticationOptions({
      rpID,
      allowCredentials: allow,
      userVerification: 'required',
      timeout: 60000
    });
    await guardarChallenge({ challenge: opts.challenge, purpose: 'login', userKey: uk });
    res.json({ ...opts, modulo });
  })
);

router.post(
  '/passkeys/login/verify',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const modulo = MODULOS.includes(body.modulo) ? body.modulo : 'ventas';
    const persistent = bool(body.persistent ?? body.remember);
    const response = body.response || body;
    const { rpID, expectedOrigin } = webauthnConfig(req);
    const challenge = decodeChallenge(response);
    if (!challenge) throw new ApiError(400, 'Respuesta inválida');

    const clavePk = `passkey:${String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'sin-ip'}`;
    const consum = await consumirChallenge(challenge, 'login', null);
    if (!consum) {
      await registrarFallido(clavePk).catch(() => {});
      throw new ApiError(400, 'Desafío inválido o expirado');
    }

    const v = await verificarLogin({ response, expectedChallenge: challenge, rpID, expectedOrigin });
    if (!v.ok) {
      await registrarFallido(clavePk).catch(() => {});
      throw new ApiError(401, 'No se pudo verificar la passkey');
    }
    await limpiarFallidos(clavePk).catch(() => {});

    const user = await resolverUsuario(v.userKey);
    if (!user) throw new ApiError(401, 'Usuario no válido');
    if (!puedeUsarModulo(user, modulo)) {
      throw new ApiError(403, 'Este usuario no tiene acceso a este módulo');
    }

    const uk = v.userKey;
    const previa = leerCookie(req, SESSION_COOKIE);
    if (previa) await revocarDispositivoPorToken(previa, 'reemplazado').catch(() => {});

    let deviceId = null;
    let deviceToken = null;
    if (persistent) {
      const dev = await crearDispositivo(req, uk);
      deviceId = dev.id;
      deviceToken = dev.token;
    }
    await guardarPrefs(uk, { remember: persistent }).catch(() => {});

    const ses = await crearSesion({ req, userKeyStr: uk, method: 'passkey', persistent, deviceId, rol: user.rol });
    fijarCookie(req, res, ses, deviceToken);
    const token = user.scope === 'ventas' ? signToken(user, ses.jti) : signOpsToken(user, ses.jti);

    await marcarReauth(ses.jti).catch(() => {});
    await marcarDesbloqueo(uk).catch(() => {});

    res.json({
      token,
      user: userDelModulo(user, modulo),
      persistent,
      expiresAt: ses.expiresAt,
      absoluteExpiresAt: ses.absoluteExpiresAt,
      hasPasskey: true
    });
  })
);

// Opciones de passkey para reautenticar/desbloquear una sesión existente.
router.post(
  '/passkeys/stepup/options',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    const creds = await passkeysParaCredenciales(ses.userKey);
    if (!creds.length) throw new ApiError(400, 'Este usuario no tiene passkeys registradas');
    const { rpID } = webauthnConfig(req);
    const opts = await generateAuthenticationOptions({
      rpID,
      allowCredentials: creds.map((c) => ({ id: c.credentialID, transports: c.transports })),
      userVerification: 'required',
      timeout: 60000
    });
    await guardarChallenge({ challenge: opts.challenge, purpose: 'stepup', userKey: ses.userKey });
    res.json(opts);
  })
);

// ---------------------------------------------------------------------------
// Gestión de passkeys (perfil)
// ---------------------------------------------------------------------------
router.get(
  '/user/passkeys',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    res.json({ items: await listarPasskeys(ses.userKey) });
  })
);

router.delete(
  '/user/passkeys/:id',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    if (!(await reauthReciente(ses.jti))) {
      throw new ApiError(403, 'Se requiere confirmar tu identidad nuevamente');
    }
    const id = intId(req.params.id);
    if (!id) throw new ApiError(400, 'Identificador inválido');
    const ok = await revocarPasskey(ses.userKey, id);
    if (!ok) throw new ApiError(404, 'Passkey no encontrada');
    res.json({ ok: true });
  })
);

router.patch(
  '/user/passkeys/:id',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    if (!(await reauthReciente(ses.jti))) {
      throw new ApiError(403, 'Se requiere confirmar tu identidad nuevamente');
    }
    const id = intId(req.params.id);
    const name = str(req.body?.device_name).slice(0, 80);
    if (!id || !name) throw new ApiError(400, 'Datos inválidos');
    const { rowCount } = await pool.query(
      `update app_user_passkeys set device_name = $3
        where id = $1 and user_key = $2 and revoked_at is null`,
      [id, ses.userKey, name]
    );
    if (!rowCount) throw new ApiError(404, 'Passkey no encontrada');
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Sesiones activas y revocación
// ---------------------------------------------------------------------------
router.get(
  '/user/sessions',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    res.json({ items: await listarSesiones(ses.userKey, ses.jti) });
  })
);

router.delete(
  '/user/sessions/:id',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    if (!(await reauthReciente(ses.jti))) {
      throw new ApiError(403, 'Se requiere confirmar tu identidad nuevamente');
    }
    const id = str(req.params.id);
    if (!id) throw new ApiError(400, 'Identificador inválido');
    const ok = await revocarSesionDeUsuario(ses.userKey, id);
    if (!ok) throw new ApiError(404, 'Sesión no encontrada');
    res.json({ ok: true });
  })
);

router.post(
  '/logout-all',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    if (!(await reauthReciente(ses.jti))) {
      throw new ApiError(403, 'Se requiere confirmar tu identidad nuevamente');
    }
    await revocarTodasSesiones(ses.userKey, 'logout-all', ses.jti);
    await bajaDispositivosDeUsuario(ses.userKey).catch(() => {});
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Cambiar contraseña (perfil) — revoca las demás sesiones
// ---------------------------------------------------------------------------
router.post(
  '/change-password',
  asyncHandler(async (req, res) => {
    const ses = await sesionActual(req);
    if (!ses) throw new ApiError(401, 'Sesión no válida');
    if (!(await reauthReciente(ses.jti))) {
      throw new ApiError(403, 'Se requiere confirmar tu identidad nuevamente');
    }
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      throw new ApiError(400, 'La nueva contraseña debe tener al menos 6 caracteres');
    }
    if (!(await verificarPasswordActual(ses.user, currentPassword))) {
      throw new ApiError(401, 'La contraseña actual no es correcta');
    }
    if (ses.user.scope === 'ventas') {
      await settingsStore.setUserPassword(ses.user.id, String(newPassword));
    } else {
      const hash = await bcrypt.hash(String(newPassword), 10);
      await pool.query(
        'update app_operarios set password_hash = $2, actualizado_en = now() where id = $1',
        [ses.user.id, hash]
      );
    }
    await revocarTodasSesiones(ses.userKey, 'cambio-contrasena', ses.jti);
    await marcarReauth(ses.jti);
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Auth de operaciones/despacho (compatibilidad): /api/operaciones/auth/*
// Acepta { usuario (email), password, persistent, modulo }
// ---------------------------------------------------------------------------
export const opsAuthRouter = Router();

opsAuthRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = req.body || {};
    const email = str(body.usuario || body.email);
    const password = body.password === undefined ? '' : String(body.password);
    const persistent = bool(body.persistent ?? body.remember);
    const modulo = body.modulo === 'despacho' ? 'despacho' : 'operaciones';

    if (!email || !password) throw new ApiError(400, 'Correo y contraseña son obligatorios');

    await ensureAppSchema().catch(() => {});
    await opsStore.ensureBootstrapChief().catch(() => {});
    await opsStore.ensureBootstrapDespacho().catch(() => {});

    const clave = claveRate(email, req);
    const bl = await bloqueoLogin(clave).catch(() => ({ bloqueado: false }));
    if (bl.bloqueado) {
      throw new ApiError(
        429,
        `Demasiados intentos. Intenta de nuevo en ${Math.ceil((bl.esperaSegundos || 60) / 60)} min.`
      );
    }

    const user = await loginOperaciones(email, password);
    if (!user) {
      await registrarFallido(clave).catch(() => {});
      throw new ApiError(401, 'Correo o contraseña incorrectos');
    }
    await limpiarFallidos(clave).catch(() => {});

    if (modulo === 'despacho' && user.rol !== 'despacho' && user.rol !== 'jefe') {
      throw new ApiError(403, 'Este usuario no pertenece a Despacho');
    }

    const uk = userKey('ops', user.id);
    const previa = leerCookie(req, SESSION_COOKIE);
    if (previa) await revocarDispositivoPorToken(previa, 'reemplazado').catch(() => {});

    let deviceId = null;
    let deviceToken = null;
    if (persistent) {
      const dev = await crearDispositivo(req, uk);
      deviceId = dev.id;
      deviceToken = dev.token;
    }
    await guardarPrefs(uk, { remember: persistent }).catch(() => {});

    const ses = await crearSesion({ req, userKeyStr: uk, method: 'password', persistent, deviceId, rol: user.rol });
    fijarCookie(req, res, ses, deviceToken);
    const token = signOpsToken(user, ses.jti);
    await marcarReauth(ses.jti).catch(() => {});
    const hasPasskey = await tienePasskeys(uk).catch(() => false);

    res.json({
      token,
      user: { id: user.id, nombre: user.nombre, email: user.email, rol: user.rol },
      persistent,
      expiresAt: ses.expiresAt,
      absoluteExpiresAt: ses.absoluteExpiresAt,
      hasPasskey
    });
  })
);

opsAuthRouter.get(
  '/me',
  requireOpsAuth,
  asyncHandler(async (req, res) => res.json({ user: req.operario }))
);

export default router;
