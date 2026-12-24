import pg from 'pg';
import { config } from './config.js';
import { ensureSecuritySchema } from './securitySchema.js';
import { ensureNotificationSchema } from './notificationSchema.js';

const { Pool } = pg;

export const isConnected = Boolean(config.databaseUrl);
const poolMax = Number(process.env.PG_POOL_MAX);

// Algunas cadenas de Supabase traen sslmode=require; lo quitamos para poder
// controlar el SSL desde aquí (supabase usa certificados que Node no valida
// por defecto en algunos entornos con proxy).
function buildConfig(url) {
  const needsSsl = /sslmode=require|supabase\.(co|in)|pooler/i.test(url);
  let limpia = url;
  try {
    const u = new URL(url);
    u.searchParams.delete('sslmode');
    limpia = u.toString();
  } catch {
    limpia = url.replace(/[?&]sslmode=[^&]*/g, '');
  }
  return {
    connectionString: limpia,
    ssl: needsSsl ? { rejectUnauthorized: false } : false,
    ...(process.env.PG_SEARCH_PATH
      ? { options: `-c search_path=${process.env.PG_SEARCH_PATH}` }
      : {}),
    max:
      Number.isFinite(poolMax) && poolMax > 0
        ? Math.trunc(poolMax)
        : process.env.VERCEL
          ? 1
          : 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000
  };
}

export const pool = isConnected ? new Pool(buildConfig(config.databaseUrl)) : null;

export async function query(text, params) {
  return pool.query(text, params);
}

// Tabla auxiliar de la plataforma (NO pertenece al A2): guarda la contraseña
// de los vendedores que existen en arc_users. Se crea sola al arrancar.
export async function ensureAppSchema() {
  if (!isConnected) return;
  await pool.query(`
    create table if not exists app_accesos (
      id_usuario    bigint primary key references arc_users(usr_idauto) on delete cascade,
      password_hash text not null,
      actualizado_en timestamptz not null default now()
    )
  `);
  await pool.query(`
    create table if not exists app_config (
      clave         text primary key,
      valor         text not null,
      actualizado_en timestamptz not null default now()
    )
  `);

  // Datos del cliente que no existen en las tablas del A2 (correo y tipo de
  // contribuyente). Se enlazan por cli_id_auto sin alterar arc_clientes.
  await pool.query(`
    create table if not exists app_clientes_extra (
      id_cliente          bigint primary key,
      email               text,
      tipo_contribuyente  text not null default 'ordinario',
      moneda              text not null default 'USD',
      actualizado_en      timestamptz not null default now()
    )
  `);

  // Módulo de operaciones de almacén: usuarios propios, órdenes de armado y
  // validación/tiempos por cada línea del pedido.
  await pool.query(`
    create table if not exists app_operarios (
      id             bigserial primary key,
      nombre         text not null,
      email          text not null,
      password_hash  text not null,
      rol            text not null default 'operario' check (rol in ('jefe','operario')),
      activo         boolean not null default true,
      creado_en      timestamptz not null default now(),
      actualizado_en timestamptz not null default now()
    )
  `);
  await pool.query(
    'create unique index if not exists app_operarios_email_uniq on app_operarios (lower(email))'
  );
  await pool.query(`
    create table if not exists app_operaciones_pedidos (
      id             bigserial primary key,
      trn_id_auto    bigint not null unique,
      operario_id    bigint references app_operarios(id) on delete set null,
      asignado_por   bigint references app_operarios(id) on delete set null,
      estado         text not null default 'asignado'
                     check (estado in ('asignado','en_proceso','armado')),
      asignado_en    timestamptz not null default now(),
      iniciado_en    timestamptz,
      finalizado_en  timestamptz,
      armado_parcial boolean not null default false,
      autorizado_por bigint references app_operarios(id) on delete set null,
      autorizado_en  timestamptz,
      validado_en    timestamptz,
      validado_por   bigint references app_operarios(id) on delete set null,
      entregado_en   timestamptz,
      entregado_por  bigint references app_operarios(id) on delete set null,
      creado_en      timestamptz not null default now(),
      actualizado_en timestamptz not null default now()
    )
  `);
  await pool.query(
    'create index if not exists app_operaciones_pedidos_operario_idx on app_operaciones_pedidos (operario_id)'
  );
  await pool.query(
    'create index if not exists app_operaciones_pedidos_estado_idx on app_operaciones_pedidos (estado)'
  );
  await pool.query(`
    create table if not exists app_operaciones_items (
      id                bigserial primary key,
      operacion_id      bigint not null references app_operaciones_pedidos(id) on delete cascade,
      linea             integer not null,
      codigo            text not null,
      descripcion       text,
      cantidad          numeric(14,2) not null default 0,
      validado          boolean not null default false,
      validado_por      bigint references app_operarios(id) on delete set null,
      validado_en       timestamptz,
      duracion_segundos integer,
      faltante          boolean not null default false,
      motivo_faltante   text,
      faltante_por      bigint references app_operarios(id) on delete set null,
      faltante_en       timestamptz,
      creado_en         timestamptz not null default now(),
      unique (operacion_id, linea)
    )
  `);
  await pool.query(
    'create index if not exists app_operaciones_items_operacion_idx on app_operaciones_items (operacion_id)'
  );

  // Migraciones idempotentes para instalaciones que ya tenían las tablas.
  await pool.query(
    'alter table app_operaciones_pedidos add column if not exists armado_parcial boolean not null default false'
  );
  await pool.query(
    'alter table app_operaciones_pedidos add column if not exists autorizado_por bigint references app_operarios(id) on delete set null'
  );
  await pool.query(
    'alter table app_operaciones_pedidos add column if not exists autorizado_en timestamptz'
  );
  await pool.query(
    'alter table app_operaciones_pedidos add column if not exists validado_en timestamptz'
  );
  await pool.query(
    'alter table app_operaciones_pedidos add column if not exists validado_por bigint references app_operarios(id) on delete set null'
  );
  await pool.query(
    'alter table app_operaciones_pedidos add column if not exists entregado_en timestamptz'
  );
  await pool.query(
    'alter table app_operaciones_pedidos add column if not exists entregado_por bigint references app_operarios(id) on delete set null'
  );
  await pool.query(
    'alter table app_operaciones_items add column if not exists faltante boolean not null default false'
  );
  await pool.query(
    'alter table app_operaciones_items add column if not exists motivo_faltante text'
  );
  await pool.query(
    'alter table app_operaciones_items add column if not exists faltante_por bigint references app_operarios(id) on delete set null'
  );
  await pool.query(
    'alter table app_operaciones_items add column if not exists faltante_en timestamptz'
  );
  await pool.query(
    'create index if not exists app_operaciones_items_faltante_idx on app_operaciones_items (operacion_id) where faltante'
  );

  // ===== Módulo de Despacho (entregas) =====
  // El rol 'despacho' (choferes/despachadores: Leo, Nelson). Se amplía el check
  // de roles de app_operarios para permitirlo.
  await pool.query(
    `alter table app_operarios drop constraint if exists app_operarios_rol_check`
  ).catch(() => {});
  await pool.query(
    `alter table app_operarios add constraint app_operarios_rol_check
       check (rol in ('jefe','operario','despacho'))`
  ).catch(() => {});

  await pool.query(`
    create table if not exists app_despachos (
      id               bigint primary key,
      trn_id_auto      bigint not null unique,
      despachador_id   bigint references app_operarios(id) on delete set null,
      recibido_en      timestamptz,
      entregado_en     timestamptz,
      es_viernes       boolean not null default false,
      nota             text,
      creado_en        timestamptz not null default now(),
      actualizado_en   timestamptz not null default now()
    )
  `);
  await pool.query(
    'create index if not exists app_despachos_despachador_idx on app_despachos (despachador_id)'
  );
  await pool.query(
    'create index if not exists app_despachos_viernes_idx on app_despachos (es_viernes) where es_viernes'
  );
  // Zona de entrega asignada manualmente a cada pedido (para agrupar por zona).
  await pool.query(
    'alter table app_despachos add column if not exists zona text'
  ).catch(() => {});
  // Datos de la entrega: quién recibió y observación.
  await pool.query(
    'alter table app_despachos add column if not exists receptor text'
  ).catch(() => {});
  await pool.query(
    'alter table app_despachos add column if not exists nota_entrega text'
  ).catch(() => {});

  // Configuración editable del calendario de despacho (zona por día).
  await pool.query(`
    create table if not exists app_despacho_config (
      clave          text primary key,
      valor          jsonb not null,
      actualizado_en timestamptz not null default now()
    )
  `);

  // Índices de lectura para las tablas del A2 (existen con datos reales).
  // Sin ellos el catálogo y el detalle de pedidos hacen recorridos completos.
  const indicesA2 = [
    'create index if not exists idx_arc_transacciones_tipo_status on arc_transacciones (trn_tipo, trn_status) where trn_tipo = 10',
    'create index if not exists idx_arc_transacciones_documento on arc_transacciones (trn_documento)',
    'create index if not exists idx_arc_detalletranvtas_doc_codigo on arc_detalletranvtas (dtv_operacion_autoincrement, dtv_documento)',
    'create index if not exists idx_arc_existencia_codigo on arc_existencia_actual (exa_codigoproducto)',
    'create index if not exists idx_arc_inventario_codigo on arc_inventario (inv_codigo)',
    'create index if not exists idx_app_operaciones_pedidos_trn on app_operaciones_pedidos (trn_id_auto)',
    'create index if not exists idx_app_operaciones_items_validado on app_operaciones_items (operacion_id, validado)'
  ];
  for (const sql of indicesA2) {
    // Si alguna tabla no existe en esta instalación, se omite sin romper el arranque.
    await pool.query(sql).catch(() => {});
  }

  // Capa de sesiones persistentes, passkeys y bloqueo (tablas propias app_auth_*).
  await ensureSecuritySchema().catch((e) => console.warn('[auth_schema]', e.message));

  // Tablas de notificaciones (campana + dispositivos push) — app_notifications, app_push_*.
  await ensureNotificationSchema().catch((e) => console.warn('[notif_schema]', e.message));
}
