import { pool } from './db.js';

// Tablas propias de notificaciones (campana + dispositivos push). No tocan
// las tablas del A2. Se crean de forma idempotente y no destructiva.
export async function ensureNotificationSchema() {
  if (!pool) return;

  await pool.query(`
    create table if not exists app_notifications (
      id               bigserial primary key,
      user_key         text not null,
      event_type       text not null,
      title            text not null,
      message          text not null,
      reference_id     text,
      reference_type   text,
      link             text,
      dedupe_key       text,
      read_at          timestamptz,
      push_sent_at     timestamptz,
      created_at       timestamptz not null default now()
    )
  `);
  await pool.query(
    'create index if not exists app_notifications_user_idx on app_notifications (user_key, created_at desc)'
  );
  await pool.query(
    'create index if not exists app_notifications_unread_idx on app_notifications (user_key) where read_at is null'
  );
  // Evita notificaciones duplicadas del mismo evento para el mismo usuario.
  await pool.query(
    `create unique index if not exists app_notifications_dedupe_uniq
       on app_notifications (user_key, dedupe_key) where dedupe_key is not null`
  );

  await pool.query(`
    create table if not exists app_push_devices (
      id              bigserial primary key,
      user_key        text not null,
      registration_id text not null unique,
      device_type     text not null default 'web',
      platform        text,
      user_agent      text,
      active          boolean not null default true,
      last_seen_at    timestamptz,
      created_at      timestamptz not null default now(),
      updated_at      timestamptz not null default now()
    )
  `);
  await pool.query(
    'create index if not exists app_push_devices_user_idx on app_push_devices (user_key)'
  );

  // Preferencia por usuario: push activado/desactivado.
  await pool.query(`
    create table if not exists app_push_prefs (
      user_key    text primary key,
      enabled     boolean not null default false,
      updated_at  timestamptz not null default now()
    )
  `);
}
