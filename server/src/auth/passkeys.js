import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from '@simplewebauthn/server';
import { pool } from '../db.js';
import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Relying Party / orígenes permitidos (validados en el servidor)
// ---------------------------------------------------------------------------
export function webauthnConfig(req) {
  // Sin WEBAUTHN_RP_ID se deduce del Host de la petición (útil en localhost).
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .replace(/:\d+$/, '');
  const rpID = config.webauthnRpId || (host || 'localhost');
  const proto = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  const origenActual = `${proto}://${req.headers['x-forwarded-host'] || req.headers.host || `${rpID}`}`;

  // Orígenes autorizados: los configurados + el del propio host (localhost).
  const origenes = new Set(config.webauthnOrigins);
  if (!origenes.size) {
    // Por defecto, el mismo origen que está sirviendo la app.
    origenes.add(origenActual);
  } else {
    // El origen actual también se acepta (staging/producción comparten RP ID).
    origenes.add(origenActual);
  }
  return { rpID, rpName: config.webauthnRpName, expectedOrigin: [...origenes] };
}

// ---------------------------------------------------------------------------
// Challenges: aleatorios, de un solo uso y con expiración (5 minutos)
// ---------------------------------------------------------------------------
const CHALLENGE_TTL_MIN = 5;

export async function guardarChallenge({ challenge, purpose, userKey = null }) {
  await pool.query(
    `insert into app_webauthn_challenges (challenge, purpose, user_key, expires_at)
     values ($1, $2, $3, now() + ($4 || ' minutes')::interval)`,
    [challenge, purpose, userKey, String(CHALLENGE_TTL_MIN)]
  );
}

// Consume el challenge: lo marca como usado de forma atómica y devuelve sus datos.
// Si ya estaba usado, expirado, o no existe → null.
export async function consumirChallenge(challenge, purpose, userKey = null) {
  if (!challenge) return null;
  const { rows } = await pool.query(
    `update app_webauthn_challenges
        set used_at = now()
      where id = (
        select id from app_webauthn_challenges
         where challenge = $1
           and purpose = $2
           and used_at is null
           and expires_at > now()
           and ($3::text is null or user_key = $3)
         order by id desc
         limit 1
         for update skip locked
      )
      returning id, user_key`,
    [challenge, purpose, userKey]
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------------------
// Passkeys del usuario (tabla app_user_passkeys)
// ---------------------------------------------------------------------------
const b64 = (buf) => Buffer.from(buf).toString('base64url');

export async function listarPasskeys(userKey) {
  const { rows } = await pool.query(
    `select id, credential_id, transports, device_name, backup_eligible,
            backup_state, created_at, last_used_at
       from app_user_passkeys
      where user_key = $1 and revoked_at is null
      order by created_at desc`,
    [userKey]
  );
  return rows.map((r) => ({
    id: Number(r.id),
    device_name: r.device_name || 'Dispositivo',
    transports: r.transports || '',
    backup_eligible: r.backup_eligible === true,
    backup_state: r.backup_state === true,
    created_at: r.created_at,
    last_used_at: r.last_used_at
  }));
}

export async function tienePasskeys(userKey) {
  const { rows } = await pool.query(
    `select count(*)::int as n from app_user_passkeys where user_key = $1 and revoked_at is null`,
    [userKey]
  );
  return Number(rows[0]?.n || 0) > 0;
}

export async function passkeysParaCredenciales(userKey) {
  const { rows } = await pool.query(
    `select id, credential_id, public_key, counter, transports
       from app_user_passkeys
      where user_key = $1 and revoked_at is null
      order by created_at desc`,
    [userKey]
  );
  return rows.map((r) => ({
    id: Number(r.id),
    credentialID: r.credential_id,
    credentialPublicKey: new Uint8Array(r.public_key),
    counter: Number(r.counter || 0),
    transports: r.transports ? r.transports.split(',') : undefined
  }));
}

export async function buscarPasskeyPorCredencial(credentialID) {
  const { rows } = await pool.query(
    `select p.id, p.user_key, p.credential_id, p.public_key, p.counter, p.transports
       from app_user_passkeys p
      where p.credential_id = $1 and p.revoked_at is null
      limit 1`,
    [credentialID]
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: Number(r.id),
    userKey: r.user_key,
    credentialID: r.credential_id,
    credentialPublicKey: new Uint8Array(r.public_key),
    counter: Number(r.counter || 0),
    transports: r.transports ? r.transports.split(',') : undefined
  };
}

export async function guardarPasskey({
  userKey,
  credentialID,
  publicKey,
  counter,
  transports,
  deviceName,
  backupEligible,
  backupState
}) {
  const { rows } = await pool.query(
    `insert into app_user_passkeys
       (user_key, credential_id, public_key, counter, transports, device_name,
        backup_eligible, backup_state)
     values ($1,$2,$3,$4,$5,$6,$7,$8)
     on conflict (credential_id) do update
       set user_key = excluded.user_key,
           public_key = excluded.public_key,
           counter = excluded.counter,
           transports = excluded.transports,
           device_name = excluded.device_name,
           backup_eligible = excluded.backup_eligible,
           backup_state = excluded.backup_state,
           revoked_at = null
     returning id`,
    [
      userKey,
      credentialID,
      Buffer.from(publicKey),
      counter,
      transports || null,
      deviceName || 'Dispositivo',
      backupEligible === true,
      backupState === true
    ]
  );
  return Number(rows[0].id);
}

export async function actualizarUsoPasskey(id, counter, backupState) {
  await pool.query(
    `update app_user_passkeys
        set counter = $2,
            last_used_at = now(),
            backup_state = coalesce($3, backup_state)
      where id = $1`,
    [id, counter, backupState === undefined ? null : backupState === true]
  );
}

export async function revocarPasskey(userKey, id) {
  const { rowCount } = await pool.query(
    `update app_user_passkeys
        set revoked_at = now()
      where id = $1 and user_key = $2 and revoked_at is null`,
    [id, userKey]
  );
  return rowCount > 0;
}

// ---------------------------------------------------------------------------
// Registro de una Passkey
// ---------------------------------------------------------------------------
export async function opcionesRegistro({ userKey, userId, nombre, login }) {
  const { rpID, rpName } = webauthnConfig({ headers: {}, secure: false });
  // Se llama desde el router, que pasa el rpID/rpName reales.
  const existentes = await passkeysParaCredenciales(userKey);
  const opts = await generateRegistrationOptions({
    rpName,
    rpID,
    userID: Buffer.from(String(userId)),
    userName: login || nombre || String(userId),
    userDisplayName: nombre || login || 'Usuario',
    attestationType: 'none',
    excludeCredentials: existentes.map((c) => ({
      id: c.credentialID,
      transports: c.transports
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred'
    }
  });
  await guardarChallenge({ challenge: opts.challenge, purpose: 'register', userKey });
  return opts;
}

export async function verificarRegistro({ response, expectedChallenge, rpID, expectedOrigin }) {
  const verificacion = await verifyRegistrationResponse({
    response,
    expectedChallenge,
    expectedOrigin,
    expectedRPID: rpID,
    requireUserVerification: true
  });
  if (!verificacion.verified || !verificacion.registrationInfo) return null;
  const info = verificacion.registrationInfo;
  return {
    credentialID: info.credential.id,
    publicKey: Buffer.from(info.credential.publicKey),
    counter: info.credential.counter || 0,
    transports: response?.response?.transports?.join(',') || null,
    backupEligible: info.credentialDeviceType === 'multiDevice',
    backupState: info.credentialBackedUp === true
  };
}

// ---------------------------------------------------------------------------
// Autenticación con Passkey
// ---------------------------------------------------------------------------
export async function opcionesLogin({ rpID, userKey = null }) {
  // Si conocemos al usuario (flujo desde sesión / bloqueo), limitamos las
  // credenciales a las suyas. En el login descubrible (sin usuario) se pide
  // que el dispositivo elija la passkey (allowCredentials vacío).
  const allow = userKey ? await passkeysParaCredenciales(userKey) : [];
  const opts = await generateAuthenticationOptions({
    rpID,
    allowCredentials: allow.map((c) => ({ id: c.credentialID, transports: c.transports })),
    userVerification: 'required',
    timeout: 60000
  });
  await guardarChallenge({ challenge: opts.challenge, purpose: 'login', userKey });
  return opts;
}

export async function verificarLogin({ response, expectedChallenge, rpID, expectedOrigin }) {
  const cred = await buscarPasskeyPorCredencial(response?.id);
  if (!cred) return { ok: false, motivo: 'credencial-no-encontrada' };

  let verificacion;
  try {
    verificacion = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin,
      expectedRPID: rpID,
      credential: {
        id: cred.credentialID,
        publicKey: cred.credentialPublicKey,
        counter: cred.counter,
        transports: cred.transports
      },
      requireUserVerification: true
    });
  } catch {
    return { ok: false, motivo: 'firma-invalida' };
  }

  if (!verificacion.verified) return { ok: false, motivo: 'no-verificada' };

  const nuevoCounter = verificacion.authenticationInfo.newCounter;
  // Protección contra reutilización: el contador no puede retroceder.
  if (cred.counter > 0 && nuevoCounter > 0 && nuevoCounter < cred.counter) {
    return { ok: false, motivo: 'contador-retrocedido' };
  }
  await actualizarUsoPasskey(
    cred.id,
    nuevoCounter,
    verificacion.authenticationInfo.credentialBackedUp
  );
  return { ok: true, passkey: cred, userKey: cred.userKey };
}

// ---------------------------------------------------------------------------
// Comprobación de compatibilidad en el navegador (se informa desde el front)
// ---------------------------------------------------------------------------
export const soportaWebAuthn = (body) => body?.webauthn === true;

export { b64 };
