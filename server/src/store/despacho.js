import { pool } from '../db.js';
import { opsStore } from './operations.js';
import { store } from './index.js';
import { config } from '../config.js';

const q = (text, params) => pool.query(text, params);

const texto = (v) => (v == null ? '' : String(v).trim());

function error(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

const segundos = (a, b) => {
  if (!a || !b) return null;
  const d = Math.floor((new Date(b).getTime() - new Date(a).getTime()) / 1000);
  return d >= 0 ? d : 0;
};

function mapPedido(r) {
  const recibido = r.recibido_en || null;
  // Se considera entregado si lo marca despacho o si ya fue entregado en el
  // pedido de operaciones (evita mostrar como "por recibir" algo ya entregado).
  const entregado = r.entregado_en || r.ops_entregado_en || null;
  return {
    id: Number(r.trn_id_auto),
    numero: r.numero,
    fecha: r.fecha,
    estado_a2: r.estado_a2 != null ? Number(r.estado_a2) : null,
    cliente_nombre: r.cliente_nombre || '',
    cliente_direccion: r.cliente_direccion || '',
    cliente_zona_a2: r.cliente_zona_a2 || '',
    zona: r.zona || '',
    vendedor_nombre: r.vendedor_nombre || '',
    validado_en: r.validado_en || null,
    despacho_id: r.despacho_id ? Number(r.despacho_id) : null,
    despachador_id: r.despachador_id ? Number(r.despachador_id) : null,
    despachador_nombre: r.despachador_nombre || null,
    recibido_en: recibido,
    entregado_en: entregado,
    es_viernes: r.es_viernes === true,
    nota: r.nota || '',
    receptor: r.receptor || '',
    nota_entrega: r.nota_entrega || '',
    // Trazabilidad (segundos)
    espera_segundos: segundos(r.validado_en, recibido),
    entrega_segundos: segundos(recibido, entregado),
    total_segundos: segundos(r.validado_en, entregado),
    // Fase en despacho
    fase: entregado ? 'entregado' : recibido ? 'en_camino' : 'por_recibir'
  };
}

const SQL = `
  select t.trn_id_auto,
         t.trn_documento as numero,
         t.trn_fechaemision as fecha,
         t.trn_status as estado_a2,
         c.cli_descripcion as cliente_nombre,
         c.cli_direccion1 as cliente_direccion,
         c.cli_zona as cliente_zona_a2,
         d.zona,
         coalesce(v.vnd_descripcion, t.trn_vendedorasignado) as vendedor_nombre,
         o.validado_en,
         o.entregado_en as ops_entregado_en,
         d.id as despacho_id,
         d.despachador_id,
         op.nombre as despachador_nombre,
         d.recibido_en,
         d.entregado_en,
         d.es_viernes,
         d.nota,
         d.receptor,
         d.nota_entrega
    from app_operaciones_pedidos o
    join arc_transacciones t on t.trn_id_auto = o.trn_id_auto
    left join arc_clientes c on c.cli_codigo = t.trn_responsable
    left join arc_vendedores v on v.vnd_codigo = t.trn_vendedorasignado
    left join app_despachos d on d.trn_id_auto = t.trn_id_auto
    left join app_operarios op on op.id = d.despachador_id
   where o.validado_en is not null`;

// Lista de pedidos en despacho.
//   modo 'por_recibir' -> validados sin recibir
//   modo 'en_camino'   -> recibidos sin entregar
//   modo 'entregados'  -> entregados (historial)
//   modo 'todos'       -> todos
async function listDespacho({ modo = 'por_recibir', despachadorId = null } = {}) {
  const where = [SQL];
  if (modo === 'por_recibir') {
    // Pendientes de recibir en despacho: aún sin recibir y no entregados.
    where.push('and d.recibido_en is null and o.entregado_en is null');
  } else if (modo === 'en_camino') {
    where.push('and d.recibido_en is not null and d.entregado_en is null');
  } else if (modo === 'entregados') {
    where.push('and d.entregado_en is not null');
  }
  if (despachadorId) {
    // Filtro por chofer: solo los pedidos asignados a ese despachador.
    where.push('and d.despachador_id = ' + Number(despachadorId));
  }
  const { rows } = await q(
    `${where.join(' ')}
     order by case when d.entregado_en is not null then 2 when d.recibido_en is not null then 1 else 0 end,
              o.validado_en asc
     limit 500`
  );
  return rows.map(mapPedido);
}

async function getOne(orderId) {
  const { rows } = await q(`${SQL} and t.trn_id_auto = $1 limit 1`, [orderId]);
  return rows[0] ? mapPedido(rows[0]) : null;
}

// Inserta fila de despacho si no existe (id manual: tablas sin secuencia).
async function asegurarDespacho(client, orderId) {
  const { rows } = await client.query(
    'select id from app_despachos where trn_id_auto = $1',
    [orderId]
  );
  if (rows.length) return rows[0].id;
  const { rows: nuevo } = await client.query(
    `insert into app_despachos (id, trn_id_auto)
     values ((select coalesce(max(id),0)+1 from app_despachos), $1)
     returning id`,
    [orderId]
  );
  return nuevo[0].id;
}

// El despachador recibe el pedido (queda "en camino").
async function recibirPedido(orderId, actor, { esViernes } = {}) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query(
      `select o.validado_en, d.recibido_en, d.entregado_en
         from app_operaciones_pedidos o
         left join app_despachos d on d.trn_id_auto = o.trn_id_auto
        where o.trn_id_auto = $1
        for update of o`,
      [orderId]
    );
    const op = rows[0];
    if (!op) throw error(404, 'Pedido no encontrado');
    if (!op.validado_en) throw error(409, 'El pedido aún no está validado por almacén');
    if (op.entregado_en) throw error(409, 'El pedido ya fue entregado');
    if (op.recibido_en) throw error(409, 'El pedido ya fue recibido por despacho');

    const despachoId = await asegurarDespacho(client, orderId);
    await client.query(
      `update app_despachos
          set despachador_id = $1,
              recibido_en = now(),
              es_viernes = $3,
              actualizado_en = now()
        where id = $2`,
      [actor.id, despachoId, esViernes === true]
    );
    await client.query('commit');
    return getOne(orderId);
  } catch (e) {
    try { await client.query('rollback'); } catch {}
    throw e;
  } finally {
    client.release();
  }
}

// El despachador entrega el pedido.
async function entregarPedido(orderId, actor, { nota, receptor } = {}) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query(
      `select d.id, d.recibido_en, d.entregado_en
         from app_despachos d
        where d.trn_id_auto = $1
        for update`,
      [orderId]
    );
    const d = rows[0];
    if (!d) throw error(409, 'Primero debes recibir el pedido');
    if (!d.recibido_en) throw error(409, 'Primero debes recibir el pedido');
    if (d.entregado_en) throw error(409, 'El pedido ya fue entregado');

    await client.query(
      `update app_despachos
          set entregado_en = now(),
              despachador_id = coalesce(despachador_id, $2),
              nota_entrega = coalesce($3, nota_entrega),
              receptor = coalesce($4, receptor),
              actualizado_en = now()
        where id = $1`,
      [d.id, actor.id, texto(nota) || null, texto(receptor) || null]
    );
    // Reflejar la entrega en el pedido de operaciones (entregado_por/en).
    await client.query(
      `update app_operaciones_pedidos
          set entregado_en = coalesce(entregado_en, now()),
              entregado_por = coalesce(entregado_por, $2),
              actualizado_en = now()
        where trn_id_auto = $1`,
      [orderId, actor.id]
    );
    await client.query('commit');
    return getOne(orderId);
  } catch (e) {
    try { await client.query('rollback'); } catch {}
    throw e;
  } finally {
    client.release();
  }
}

// Asigna la zona de entrega a un pedido (para agrupar/organizar).
async function asignarZona(orderId, zona) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const despachoId = await asegurarDespacho(client, orderId);
    await client.query(
      `update app_despachos set zona = $2, actualizado_en = now() where id = $1`,
      [despachoId, texto(zona) || null]
    );
    await client.query('commit');
    return getOne(orderId);
  } catch (e) {
    try { await client.query('rollback'); } catch {}
    throw e;
  } finally {
    client.release();
  }
}

// Calendario por defecto: qué zona corresponde a cada día (1=lunes..5=viernes).
// Cada día puede atender varias zonas.
const CALENDARIO_DEFAULT = [
  { dia: 1, nombre: 'Lunes', zonas: ['Guarenas-Guatire', 'Mariches'] },
  { dia: 2, nombre: 'Martes', zonas: ['Antes de Plaza Venezuela'] },
  { dia: 3, nombre: 'Miércoles', zonas: ['Oeste'] },
  { dia: 4, nombre: 'Jueves', zonas: ['Altos Mirandinos'] },
  { dia: 5, nombre: 'Viernes', zonas: ['Este', 'Eagle Transporte'] }
];

// Convierte una entrada del calendario al formato { dia, nombre, zonas: [] }.
// Soporta el formato viejo { zona } para migrar sin perder datos.
function normalizarDia(c) {
  const zonas = Array.isArray(c?.zonas)
    ? c.zonas.map((z) => texto(z)).filter(Boolean)
    : texto(c?.zona)
      ? [texto(c.zona)]
      : [];
  return {
    dia: Number(c?.dia),
    nombre:
      texto(c?.nombre) ||
      CALENDARIO_DEFAULT.find((d) => d.dia === Number(c?.dia))?.nombre ||
      '',
    zonas
  };
}

async function getCalendario() {
  const { rows } = await q(
    `select valor from app_despacho_config where clave = 'calendario' limit 1`
  );
  if (rows[0]?.valor && Array.isArray(rows[0].valor)) {
    return rows[0].valor.map(normalizarDia).sort((a, b) => a.dia - b.dia);
  }
  return CALENDARIO_DEFAULT;
}

async function setCalendario(calendario) {
  if (!Array.isArray(calendario) || calendario.length === 0) {
    throw error(400, 'Calendario inválido');
  }
  const limpio = calendario
    .filter((c) => c && c.dia != null)
    .map(normalizarDia)
    .sort((a, b) => a.dia - b.dia);

  // Upsert (la tabla puede no tener id; clave es PK).
  await q(
    `insert into app_despacho_config (clave, valor, actualizado_en)
     values ('calendario', $1::jsonb, now())
     on conflict (clave) do update
       set valor = excluded.valor, actualizado_en = now()`,
    [JSON.stringify(limpio)]
  );
  return limpio;
}

// Choferes/despachadores activos (rol despacho) para el filtro.
async function listDespachadores() {
  const { rows } = await q(
    `select id, nombre from app_operarios
      where rol = 'despacho' and activo is not false
      order by nombre`
  );
  return rows.map((r) => ({ id: Number(r.id), nombre: r.nombre }));
}

// Zonas existentes (para sugerencias en el selector).
async function listZonas() {
  // Zonas usadas en pedidos + todas las zonas del calendario (para el selector).
  const { rows } = await q(
    `select distinct zona from app_despachos where zona is not null and zona <> ''`
  );
  const set = new Set(rows.map((r) => r.zona));
  const cal = await getCalendario();
  cal.forEach((c) => (c.zonas || []).forEach((z) => set.add(z)));
  return [...set].sort((a, b) => a.localeCompare(b));
}

// Marca/desmarca un pedido como "transporte del viernes".
async function marcarViernes(orderId, esViernes) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const despachoId = await asegurarDespacho(client, orderId);
    await client.query(
      `update app_despachos set es_viernes = $2, actualizado_en = now() where id = $1`,
      [despachoId, esViernes === true]
    );
    await client.query('commit');
    return getOne(orderId);
  } catch (e) {
    try { await client.query('rollback'); } catch {}
    throw e;
  } finally {
    client.release();
  }
}

// Reporte de tiempos por despachador y resumen.
async function reporteDespacho({ desde = null, hasta = null, zona = null } = {}) {
  const cond = [];
  const params = [];
  if (desde) { params.push(desde); cond.push(`d.entregado_en >= $${params.length}`); }
  if (hasta) { params.push(hasta); cond.push(`d.entregado_en <= $${params.length}`); }
  if (zona) { params.push(zona); cond.push(`d.zona = $${params.length}`); }
  const filtro = cond.length ? 'and ' + cond.join(' and ') : '';

  // Por despachador.
  const { rows } = await q(
    `select op.id as despachador_id,
            op.nombre as despachador,
            count(*)::int as entregados,
            avg(extract(epoch from (d.recibido_en - o.validado_en)))::int as espera_prom,
            avg(extract(epoch from (d.entregado_en - d.recibido_en)))::int as entrega_prom,
            avg(extract(epoch from (d.entregado_en - o.validado_en)))::int as total_prom
       from app_despachos d
       join app_operaciones_pedidos o on o.trn_id_auto = d.trn_id_auto
       left join app_operarios op on op.id = d.despachador_id
      where d.entregado_en is not null ${filtro}
      group by op.id, op.nombre
      order by entregados desc`,
    params
  );

  // Por zona.
  const { rows: porZona } = await q(
    `select coalesce(d.zona, 'Sin zona') as zona,
            count(*)::int as entregados,
            avg(extract(epoch from (d.entregado_en - o.validado_en)))::int as total_prom
       from app_despachos d
       join app_operaciones_pedidos o on o.trn_id_auto = d.trn_id_auto
      where d.entregado_en is not null ${filtro}
      group by coalesce(d.zona, 'Sin zona')
      order by entregados desc`,
    params
  );

  return { porDespachador: rows, porZona, total: rows.reduce((s, r) => s + r.entregados, 0) };
}

// Detalle completo del pedido (productos, totales) para el chofer.
async function getDetalle(orderId) {
  const base = await getOne(orderId);
  if (!base) return null;
  let pedido = null;
  let empresa = null;
  try {
    pedido = await store.getOrder(orderId);
    empresa = await store.getCompany();
  } catch {
    pedido = null;
  }
  return {
    despacho: base,
    pedido, // { numero, fecha, cliente, detalles, subtotal, impuestos, total, ... }
    empresa,
    currency: config.currency
  };
}

// Hoja de ruta: pedidos del día (validados) agrupados por zona.
async function hojaRuta() {
  const items = await listDespacho({ modo: 'por_recibir' });
  const enCamino = await listDespacho({ modo: 'en_camino' });
  const todos = [...items, ...enCamino];
  const porZona = new Map();
  for (const p of todos) {
    const z = p.zona || 'Sin zona';
    if (!porZona.has(z)) porZona.set(z, []);
    porZona.get(z).push(p);
  }
  return [...porZona.entries()]
    .sort(([a], [b]) => (a === 'Sin zona' ? 1 : b === 'Sin zona' ? -1 : a.localeCompare(b)))
    .map(([zona, pedidos]) => ({ zona, pedidos, total: pedidos.length }));
}

export const despachoStore = {
  // El bootstrap vive en el store de operaciones (mismo padrón de usuarios).
  ensureBootstrapDespacho: () => opsStore.ensureBootstrapDespacho(),
  listDespacho,
  getOne,
  recibirPedido,
  entregarPedido,
  marcarViernes,
  asignarZona,
  listZonas,
  listDespachadores,
  getCalendario,
  setCalendario,
  getDetalle,
  hojaRuta,
  reporteDespacho
};
