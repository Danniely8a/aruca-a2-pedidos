import { pool } from './db.js';

// Todas las tablas propias de la capa de autenticación (no tocan las tablas A2).
// Se crean de forma idempotente y tolerante a fallos: si la BD no está disponible
// el arranque no se rompe (el login responde igual que siempre).
export async function ensureSecuritySchema() {
  if (!pool) return;
  // (pool se importa arriba; la función se llama tras inicializar db.js)
  // Dispositivos/navegadores donde el usuario tiene "Mantener sesión iniciada".
  // La cookie del navegador guarda el token aleatorio; aquí solo su hash.
  await pool.query(`
    create table if not exists app_auth_devices (
      id                 bigserial primary key,
      user_key           text not null,
      token_hash         text not null unique,
      user_agent         text,
      ip                 text,
      created_at         timestamptz not null default now(),
      last_seen_at       timestamptz,
      expires_at         timestamptz not null,
      revoked_at         timestamptz
    )
  `);
  await pool.query(
    'create index if not exists app_auth_devices_user_idx on app_auth_devices (user_key)'
  );

  // Sesiones activas. `jti` identifica la sesión dentro del JWT.
  // La sesión se valida en cada petición: revocada/expirada → 401.
  await pool.query(`
    create table if not exists app_auth_sessions (
      jti            text primary key,
      user_key       text not null,
      device_id      bigint references app_auth_devices(id) on delete set null,
      method         text not null default 'password',
      user_agent     text,
      ip             text,
      persistent     boolean not null default false,
      created_at     timestamptz not null default now(),
      last_seen_at   timestamptz not null default now(),
      expires_at     timestamptz not null,
      absolute_expires_at timestamptz not null,
      revoked_at     timestamptz,
      revoked_reason text
    )
  `);
  await pool.query(
    'create index if not exists app_auth_sessions_user_idx on app_auth_sessions (user_key)'
  );
  await pool.query(
    'create index if not exists app_auth_sessions_device_idx on app_auth_sessions (device_id)'
  );

  // Passkeys (WebAuthn) del usuario. Se permiten varias por usuario.
  // user_key = 'ventas:<id arc_users>' | 'ops:<id app_operarios>'
  await pool.query(`
    create table if not exists app_user_passkeys (
      id                bigserial primary key,
      user_key          text not null,
      credential_id     text not null unique,
      public_key        bytea not null,
      counter           bigint not null default 0,
      transports        text,
      device_name       text,
      backup_eligible   boolean not null default false,
      backup_state      boolean not null default false,
      created_at        timestamptz not null default now(),
      last_used_at      timestamptz,
      revoked_at        timestamptz
    )
  `);
  await pool.query(
    'create index if not exists app_user_passkeys_user_idx on app_user_passkeys (user_key)'
  );

  // Challenges WebAuthn: aleatorios, de un solo uso y con expiración.
  await pool.query(`
    create table if not exists app_webauthn_challenges (
      id           bigserial primary key,
      challenge    text not null,
      purpose      text not null check (purpose in ('register','login','stepup')),
      user_key     text,
      expires_at   timestamptz not null,
      used_at      timestamptz,
      created_at   timestamptz not null default now()
    )
  `);
  await pool.query(
    'create index if not exists app_webauthn_challenges_challenge_idx on app_webauthn_challenges (challenge)'
  );
  await pool.query(
    'create index if not exists app_webauthn_challenges_expira_idx on app_webauthn_challenges (expires_at)'
  );

  // Rate limiting mínimo de intentos de login (por usuario+IP y por IP).
  await pool.query(`
    create table if not exists app_auth_rate (
      clave        text primary key,
      intentos     integer not null default 0,
      bloqueado_hasta timestamptz,
      actualizado_en timestamptz not null default now()
    )
  `);

  // Configuración por usuario: mantener sesión, bloqueo de la aplicación.
  await pool.query(`
    create table if not exists app_auth_prefs (
      user_key          text primary key,
      remember          boolean not null default false,
      lock_mode         text not null default 'off'
                        check (lock_mode in ('off','reopen','1m','5m','15m')),
      last_active_at    timestamptz,
      last_unlock_at    timestamptz,
      updated_at        timestamptz not null default now()
    )
  `);

  // Reautenticaciones recientes (step-up) para operaciones sensibles.
  // El JWT lleva `reauth` (timestamp); se verifica aquí para no confiar
  // únicamente en lo que diga el cliente.
  await pool.query(`
    create table if not exists app_auth_reauth (
      jti          text primary key,
      verified_at  timestamptz not null default now()
    )
  `);
}
