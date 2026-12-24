import { pool } from '../db.js';
import { ensureNotificationSchema } from '../notificationSchema.js';
import { enviarPush, initFcm, pushDisponible } from './fcm.js';

// ---------------------------------------------------------------------------
// Destinatarios por rol / usuario
// user_key = 'ventas:<arc_users.usr_idauto>' | 'ops:<app_operarios.id>'
// ---------------------------------------------------------------------------
const opsActivos = async (...roles) => {
  try {
    const { rows } = await pool.query(
      `select id from app_operarios
        where activo is not false and rol = any($1::text[])`,
      [roles]
    );
    return rows.map((r) => `ops:${r.id}`);
  } catch {
    return [];
  }
};

const vendedorDePedido = async (orderId) => {
  try {
    const { rows } = await pool.query(
      'select trn_user from arc_transacciones where trn_id_auto = $1',
      [orderId]
    );
    const id = Number(rows[0]?.trn_user);
    return Number.isFinite(id) && id > 0 ? [`ventas:${id}`] : [];
  } catch {
    return [];
  }
};

const operarioAsignadoDePedido = async (orderId) => {
  try {
    const { rows } = await pool.query(
      'select operario_id from app_operaciones_pedidos where trn_id_auto = $1',
      [orderId]
    );
    const id = Number(rows[0]?.operario_id);
    return Number.isFinite(id) && id > 0 ? [`ops:${id}`] : [];
  } catch {
    return [];
  }
};

const despachadorDePedido = async (orderId) => {
  try {
    const { rows } = await pool.query(
      'select despachador_id from app_despachos where trn_id_auto = $1',
      [orderId]
    );
    const id = Number(rows[0]?.despachador_id);
    return Number.isFinite(id) && id > 0 ? [`ops:${id}`] : [];
  } catch {
    return [];
  }
};

const unicos = (arr) => [...new Set(arr.filter(Boolean))];

// ---------------------------------------------------------------------------
// Crear notificación para un usuario: guarda en la campana y envía push
// (si hay Firebase y dispositivos activos). Nunca lanza error hacia afuera:
// un fallo de notificación no debe impedir la operación del pedido.
// ---------------------------------------------------------------------------
async function entregar(userKey, evento) {
  if (!userKey) return;
  let notifId = null;
  try {
    const { rows } = await pool.query(
      `insert into app_notifications
         (user_key, event_type, title, message, reference_id, reference_type, link, dedupe_key)
       values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (user_key, dedupe_key) where dedupe_key is not null
         do nothing
       returning id`,
      [
        userKey,
        evento.event_type,
        evento.title,
        evento.message,
        evento.reference_id != null ? String(evento.reference_id) : null,
        evento.reference_type || 'pedido',
        evento.link || '/',
        evento.dedupe_key || null
      ]
    );
    if (!rows[0]) return; // duplicado: ya existía
    notifId = rows[0].id;

    // Push: solo si el usuario lo tiene activado y tiene dispositivos activos.
    const pref = await pool.query(
      'select enabled from app_push_prefs where user_key = $1',
      [userKey]
    );
    // Si no hay fila de preferencia, se considera habilitado si tiene dispositivos.
    const habilitado = pref.rows[0] ? pref.rows[0].enabled === true : true;
    if (!habilitado) return;

    if (!pushDisponible()) await initFcm();
    if (!pushDisponible()) return;

    const devs = await pool.query(
      `select registration_id from app_push_devices
        where user_key = $1 and active is not false`,
      [userKey]
    );
    const tokens = devs.rows.map((r) => r.registration_id);
    if (!tokens.length) return;

    const res = await enviarPush(tokens, {
      title: evento.title,
      message: evento.message,
      event_type: evento.event_type,
      reference_id: evento.reference_id,
      reference_type: evento.reference_type || 'pedido',
      link: evento.link || '/',
      notification_id: notifId,
      dedupe_key: evento.dedupe_key || null
    });

    if (res.sent > 0) {
      await pool
        .query('update app_notifications set push_sent_at = now() where id = $1', [notifId])
        .catch(() => {});
    }
    if (res.invalid.length) {
      await pool
        .query(
          'update app_push_devices set active = false, updated_at = now() where registration_id = any($1::text[])',
          [res.invalid]
        )
        .catch(() => {});
    }
  } catch (e) {
    console.warn('[notif] No se pudo entregar la notificación:', e.message);
  }
}

async function notificar(variosKeys, evento) {
  const keys = unicos(variosKeys);
  await Promise.all(keys.map((k) => entregar(k, evento)));
}

// ---------------------------------------------------------------------------
// Eventos de negocio (adaptados a los estados/flujos reales)
//   - Nuevo pedido / presupuesto  → Almacén (jefes y operarios de almacén)
//   - Pedido preparado (validado) → Despacho (despachadores)
//   - Pedido despachado (recibido en despacho) → vendedor responsable
//   - Pedido entregado            → vendedor responsable
//   - Incidencia (faltante)       → jefe de almacén (+ operario asignado)
//   - Pedido anulado              → personal involucrado
// ---------------------------------------------------------------------------
export const eventos = {
  async nuevoDocumento({ orderId, numero, tipo, cliente, vendedor }) {
    await ensureNotificationSchema().catch(() => {});
    const esPresu = Number(tipo) === 9;
    const tipoTxt = esPresu ? 'Presupuesto' : 'Pedido';
    const destinatarios = await opsActivos('jefe', 'operario');
    await notificar(destinatarios, {
      event_type: 'nuevo_pedido',
      title: `${tipoTxt} nuevo`,
      message: `${tipoTxt} ${numero || orderId}${cliente ? ` · ${cliente}` : ''} listo para preparar.`,
      reference_id: orderId,
      reference_type: 'pedido',
      link: `/operaciones/pedidos/${orderId}`,
      dedupe_key: `nuevo:${orderId}`
    });
  },

  async pedidoPreparado({ orderId, numero }) {
    await ensureNotificationSchema().catch(() => {});
    const destinatarios = await opsActivos('despacho');
    await notificar(destinatarios, {
      event_type: 'pedido_preparado',
      title: 'Pedido preparado',
      message: `Pedido ${numero || orderId} listo en almacén para despachar.`,
      reference_id: orderId,
      reference_type: 'pedido',
      link: `/despacho?pedido=${orderId}`,
      dedupe_key: `preparado:${orderId}`
    });
  },

  async pedidoDespachado({ orderId, numero }) {
    await ensureNotificationSchema().catch(() => {});
    const destinatarios = await vendedorDePedido(orderId);
    await notificar(destinatarios, {
      event_type: 'pedido_despachado',
      title: 'Pedido despachado',
      message: `Pedido ${numero || orderId} salió a ruta.`,
      reference_id: orderId,
      reference_type: 'pedido',
      link: `/pedidos/${orderId}`,
      dedupe_key: `despachado:${orderId}`
    });
  },

  async pedidoEntregado({ orderId, numero }) {
    await ensureNotificationSchema().catch(() => {});
    const destinatarios = await vendedorDePedido(orderId);
    await notificar(destinatarios, {
      event_type: 'pedido_entregado',
      title: 'Pedido entregado',
      message: `Pedido ${numero || orderId} fue entregado.`,
      reference_id: orderId,
      reference_type: 'pedido',
      link: `/pedidos/${orderId}`,
      dedupe_key: `entregado:${orderId}`
    });
  },

  async incidencia({ orderId, numero, item, motivo }) {
    await ensureNotificationSchema().catch(() => {});
    const jefes = await opsActivos('jefe');
    const operario = await operarioAsignadoDePedido(orderId);
    const destinatarios = unicos([...jefes, ...operario]);
    await notificar(destinatarios, {
      event_type: 'incidencia',
      title: 'Incidencia en pedido',
      message: `Pedido ${numero || orderId}${item ? ` · ${item}` : ''}: faltante${
        motivo ? ` (${motivo})` : ''
      }.`,
      reference_id: orderId,
      reference_type: 'pedido',
      link: `/operaciones/pedidos/${orderId}`,
      dedupe_key: `faltante:${orderId}:${item || ''}`
    });
  },

  async pedidoAnulado({ orderId, numero, tipo }) {
    await ensureNotificationSchema().catch(() => {});
    const esPresu = Number(tipo) === 9;
    const tipoTxt = esPresu ? 'Presupuesto' : 'Pedido';
    const [jefes, operario, despacho] = await Promise.all([
      opsActivos('jefe'),
      operarioAsignadoDePedido(orderId),
      despachadorDePedido(orderId)
    ]);
    const destinatarios = unicos([...jefes, ...operario, ...despacho]);
    await notificar(destinatarios, {
      event_type: 'pedido_anulado',
      title: `${tipoTxt} anulado`,
      message: `${tipoTxt} ${numero || orderId} fue anulado.`,
      reference_id: orderId,
      reference_type: 'pedido',
      link: `/pedidos/${orderId}`,
      dedupe_key: `anulado:${orderId}`
    });
  }
};

// ---------------------------------------------------------------------------
// Campana: listar, contador, marcar leídas
// ---------------------------------------------------------------------------
export async function listarNotificaciones(userKey, { limit = 40 } = {}) {
  await ensureNotificationSchema().catch(() => {});
  const { rows } = await pool.query(
    `select id, event_type, title, message, reference_id, reference_type, link,
            read_at, created_at
       from app_notifications
      where user_key = $1
      order by created_at desc, id desc
      limit $2`,
    [userKey, Math.min(100, Math.max(1, Number(limit) || 40))]
  );
  return rows.map((r) => ({
    id: Number(r.id),
    event_type: r.event_type,
    title: r.title,
    message: r.message,
    reference_id: r.reference_id,
    reference_type: r.reference_type,
    link: r.link,
    read: r.read_at != null,
    read_at: r.read_at,
    created_at: r.created_at
  }));
}

export async function contarNoLeidas(userKey) {
  await ensureNotificationSchema().catch(() => {});
  const { rows } = await pool.query(
    'select count(*)::int as n from app_notifications where user_key = $1 and read_at is null',
    [userKey]
  );
  return Number(rows[0]?.n || 0);
}

export async function marcarLeida(userKey, id) {
  const { rowCount } = await pool.query(
    'update app_notifications set read_at = now() where id = $1 and user_key = $2 and read_at is null',
    [id, userKey]
  );
  return rowCount > 0;
}

export async function marcarTodasLeidas(userKey) {
  await pool.query(
    'update app_notifications set read_at = now() where user_key = $1 and read_at is null',
    [userKey]
  );
}

// ---------------------------------------------------------------------------
// Dispositivos push
// ---------------------------------------------------------------------------
export async function registrarDispositivo(userKey, { registrationId, deviceType = 'web', platform, userAgent }) {
  await ensureNotificationSchema().catch(() => {});
  const id = String(registrationId || '').trim();
  if (!id) throw new Error('registration_id obligatorio');
  await pool.query(
    `insert into app_push_devices
       (user_key, registration_id, device_type, platform, user_agent, active, last_seen_at)
     values ($1,$2,$3,$4,$5,true,now())
     on conflict (registration_id) do update
       set user_key = excluded.user_key,
           device_type = excluded.device_type,
           platform = excluded.platform,
           user_agent = excluded.user_agent,
           active = true,
           last_seen_at = now(),
           updated_at = now()`,
    [userKey, id, String(deviceType || 'web').slice(0, 30), platform ? String(platform).slice(0, 40) : null, userAgent ? String(userAgent).slice(0, 300) : null]
  );
  return true;
}

export async function bajaDispositivo(userKey, registrationId) {
  await pool.query(
    `update app_push_devices set active = false, updated_at = now()
      where user_key = $1 and registration_id = $2`,
    [userKey, String(registrationId || '')]
  );
}

// Al cerrar sesión: desvincular del usuario todos sus dispositivos activos
// (evita que el próximo usuario del mismo navegador reciba sus notificaciones).
export async function bajaDispositivosDeUsuario(userKey) {
  await pool.query(
    'update app_push_devices set active = false, updated_at = now() where user_key = $1 and active is not false',
    [userKey]
  ).catch(() => {});
}

export async function obtenerPrefsPush(userKey) {
  await ensureNotificationSchema().catch(() => {});
  const { rows } = await pool.query(
    'select enabled from app_push_prefs where user_key = $1',
    [userKey]
  );
  const devs = await pool.query(
    'select count(*)::int as n from app_push_devices where user_key = $1 and active is not false',
    [userKey]
  );
  return {
    enabled: rows[0] ? rows[0].enabled === true : false,
    devices: Number(devs.rows[0]?.n || 0),
    push_server: pushDisponible()
  };
}

export async function guardarPrefsPush(userKey, enabled) {
  await ensureNotificationSchema().catch(() => {});
  await pool.query(
    `insert into app_push_prefs (user_key, enabled, updated_at)
     values ($1, $2, now())
     on conflict (user_key) do update set enabled = excluded.enabled, updated_at = now()`,
    [userKey, enabled === true]
  );
  return { enabled: enabled === true };
}

// Notificación de prueba (push + campana).
export async function enviarPrueba(userKey) {
  await ensureNotificationSchema().catch(() => {});
  await entregar(userKey, {
    event_type: 'prueba',
    title: 'Notificación de prueba',
    message: 'Las notificaciones push de A2 Pedidos funcionan correctamente.',
    reference_type: 'prueba',
    link: '/perfil',
    dedupe_key: `prueba:${Date.now()}`
  });
}

export { initFcm, pushDisponible };
