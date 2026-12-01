import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';
import { config } from '../src/config.js';
import { crear } from './esquema-test.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUERTO = 4001;
const BASE = `http://localhost:${PUERTO}`;
const CUENTAS = [
  ['admin@empresa.com', 'admin123'],
  ['carlos@empresa.com', 'vendedor123'],
  ['maria@empresa.com', 'vendedor123']
];

let ok = 0;
let mal = 0;
const check = (nombre, cond, extra = '') => {
  if (cond) {
    ok += 1;
    console.log(`  ✔ ${nombre}`);
  } else {
    mal += 1;
    console.log(`  ✘ ${nombre} ${extra}`);
  }
};

async function seed() {
  // Recrea el esquema de prueba: cada corrida parte de cero y jamás toca public.*
  await crear(pool);
  const c = await pool.connect();
  try {
    // search_path SOLO a2_test: así jamás se escriben las tablas públicas del A2
    await c.query('set search_path to a2_test');
    await c.query(fs.readFileSync(path.join(__dirname, '../sql/demo.sql'), 'utf8'));
    await c.query(fs.readFileSync(path.join(__dirname, '../sql/triggers.sql'), 'utf8'));
    for (const [login, pwd] of CUENTAS) {
      const { rows } = await c.query(
        'select usr_idauto from arc_users where usr_login = $1',
        [login]
      );
      if (!rows[0]) continue;
      const hash = await bcrypt.hash(pwd, 10);
      await c.query(
        `insert into a2_test.app_accesos (id_usuario, password_hash) values ($1,$2)
         on conflict (id_usuario) do update set password_hash = excluded.password_hash`,
        [rows[0].usr_idauto, hash]
      );
    }
  } finally {
    c.release();
  }
}

const req = async (ruta, { method = 'GET', token, body } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${ruta}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  let data = {};
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
};

async function esperarServicio(intentos = 40) {
  for (let i = 0; i < intentos; i += 1) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

async function main() {
  console.log('1) Cargando datos de prueba en a2_test …');
  await seed();

  const url = new URL(config.databaseUrl);
  url.searchParams.delete('sslmode');

  console.log('2) Arrancando API de prueba (puerto 4001) …');
  const servidor = spawn(process.execPath, ['src/index.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      DATABASE_URL: url.toString(),
      PG_SEARCH_PATH: 'a2_test,public',
      PG_POOL_MAX: '1',
      PORT: String(PUERTO),
      OPS_ADMIN_NOMBRE: 'Jefe de Almacén',
      OPS_ADMIN_EMAIL: 'jefe@empresa.com',
      OPS_ADMIN_PASSWORD: 'almacen123'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  servidor.stdout.on('data', (d) => process.stdout.write(`   [api] ${d}`));
  servidor.stderr.on('data', (d) => process.stderr.write(`   [api] ${d}`));

  try {
    if (!(await esperarServicio())) throw new Error('La API no arrancó');

    console.log('3) Pruebas:');
    const health = await req('/api/health');
    check('health en modo postgres', health.data.mode === 'postgres');
    check('tasa de impuesto = 0.16', health.data.taxRate === 0.16, `=${health.data.taxRate}`);

    const sinToken = await req('/api/productos');
    check('productos sin token → 401', sinToken.status === 401);

    const malo = await req('/api/auth/login', {
      method: 'POST',
      body: { usuario: 'admin@empresa.com', password: 'incorrecta' }
    });
    check('login con contraseña mala → 401', malo.status === 401);

    const admin = await req('/api/auth/login', {
      method: 'POST',
      body: { usuario: 'admin@empresa.com', password: 'admin123' }
    });
    check('login admin', admin.status === 200, JSON.stringify(admin.data));
    const tAdmin = admin.data.token;

    const carlos = await req('/api/auth/login', {
      method: 'POST',
      body: { usuario: 'carlos@empresa.com', password: 'vendedor123' }
    });
    check('login vendedor', carlos.status === 200);
    const tCarlos = carlos.data.token;

    const carlosMayus = await req('/api/auth/login', {
      method: 'POST',
      body: { usuario: 'CARLOS@EMPRESA.COM', password: 'vendedor123' }
    });
    check(
      'login con correo en mayúsculas',
      carlosMayus.status === 200,
      `=${carlosMayus.status}`
    );

    const productos = await req('/api/productos', { token: tAdmin });
    check('catálogo trae 16 productos', productos.data.total === 16, `=${productos.data.total}`);
    check(
      'producto con existencias calculadas',
      Number(productos.data.items[0]?.existencia) >= 0
    );

    const busca = await req('/api/productos?q=sierra', { token: tAdmin });
    check('búsqueda "sierra" encuentra resultados', busca.data.total > 0, `=${busca.data.total}`);

    const clientes = await req('/api/clientes', { token: tAdmin });
    check('clientes = 6', clientes.data.total === 6, `=${clientes.data.total}`);

    const cat = await req('/api/productos/categorias', { token: tAdmin });
    check('categorías = 4', cat.data.items.length === 4, `=${cat.data.items.length}`);

    // Los IDs son IDENTITY: se resuelven por código, nunca se asumen fijos
    const p1 = productos.data.items.find((x) => x.codigo === 'P-1001');
    const p5 = productos.data.items.find((x) => x.codigo === 'P-1005');
    check('productos P-1001 y P-1005 resueltos', Boolean(p1 && p5), `p1=${p1?.id} p5=${p5?.id}`);
    const cli = clientes.data.items.find((x) => x.codigo === 'C-0001');
    check('cliente C-0001 resuelto', Boolean(cli), `=${cli?.id}`);

    const cli1 = await req(`/api/clientes/${cli?.id}`, { token: tAdmin });
    check('detalle cliente', cli1.data.cliente?.nombre === 'Almacén El Progreso', JSON.stringify(cli1.data.cliente));

    const cli3 = clientes.data.items.find((x) => x.codigo === 'C-0003');
    const propiosCarlos = await req('/api/clientes', { token: tCarlos });
    check(
      'vendedor solo ve sus propios clientes',
      propiosCarlos.data.total === 3 &&
        (propiosCarlos.data.items || []).every((x) =>
          ['C-0001', 'C-0002', 'C-0005'].includes(x.codigo)
        ),
      JSON.stringify(propiosCarlos.data.items?.map((x) => x.codigo))
    );
    const clienteAjeno = await req(`/api/clientes/${cli3?.id}`, {
      token: tCarlos
    });
    check(
      'vendedor no puede ver el cliente de otro vendedor → 404',
      clienteAjeno.status === 404,
      `=${clienteAjeno.status}`
    );
    const clientePropio = await req(`/api/clientes/${cli?.id}`, {
      token: tCarlos
    });
    check(
      'vendedor puede ver su propio cliente → 200',
      clientePropio.status === 200,
      `=${clientePropio.status}`
    );

    const precioCat = Number(p1?.precio);
    const precio = Number.isFinite(precioCat) && precioCat > 0 ? precioCat : 150;
    check('producto con precio de lista', Number.isFinite(precioCat) && precioCat > 0, `=${p1?.precio}`);

    const creado = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        observacion: 'Pedido de prueba E2E',
        items: [
          { producto_id: p1?.id, cantidad: 2, precio },
          { producto_id: p5?.id, cantidad: 1, precio: Number(p5?.precio) || 80 }
        ]
      }
    });
    check('crear pedido → 201', creado.status === 201, JSON.stringify(creado.data));
    const numero = creado.data?.pedido?.numero;
    check('número de documento generado', Boolean(numero), `=${numero}`);
    // 2*12500 + 1350 (P-1005) con 5% de descuento en la segunda línea
    const t = creado.data?.totales || {};
    check('subtotal = 26350', Number(t.subtotal) === 26350, `=${t.subtotal}`);
    check('sin descuentos de línea', Number(t.descuento) === 0, `=${t.descuento}`);
    check('impuestos = base * 0.16', Number(t.impuestos) === 4216, `=${t.impuestos}`);
    check('total = 30566.00', Number(t.total) === 30566, `=${t.total}`);

    const historial = await req('/api/pedidos', { token: tCarlos });
    check('historial del vendedor = 1', historial.data.total === 1, `=${historial.data.total}`);

    const adminTodos = await req('/api/pedidos?todos=1', { token: tAdmin });
    check('admin ve todos los pedidos', adminTodos.data.total >= 1, `=${adminTodos.data.total}`);

    const detalle = await req(`/api/pedidos/${creado.data.pedido.id}`, { token: tCarlos });
    check('detalle con 2 líneas', detalle.data.pedido?.detalles?.length === 2, JSON.stringify(detalle.data.pedido?.detalles));
    check('línea con descripción del producto', Boolean(detalle.data.pedido?.detalles?.[0]?.producto?.descripcion));
    check(
      'detalle incluye datos de la empresa para el comprobante',
      Boolean(detalle.data.empresa?.descripcion && detalle.data.empresa?.idfiscal),
      JSON.stringify(detalle.data.empresa)
    );
    check(
      'detalle incluye ficha completa del cliente',
      Boolean(detalle.data.pedido?.cliente?.telefono),
      JSON.stringify(detalle.data.pedido?.cliente)
    );

    // --- Módulo de operaciones de almacén ---------------------------------
    const opsLogin = await req('/api/operaciones/auth/login', {
      method: 'POST',
      body: { usuario: 'jefe@empresa.com', password: 'almacen123' }
    });
    check(
      'login de jefe de almacén',
      opsLogin.status === 200,
      JSON.stringify(opsLogin.data)
    );
    const tOps = opsLogin.data.token;

    check(
      'operaciones sin token → 401',
      (await req('/api/operaciones/pedidos')).status === 401
    );
    check(
      'token de ventas no entra a operaciones → 401',
      (await req('/api/operaciones/pedidos', { token: tAdmin })).status === 401
    );
    check(
      'token de operaciones no entra a ventas → 401',
      (await req('/api/pedidos', { token: tOps })).status === 401
    );

    const operarioCreado = await req('/api/operaciones/operarios', {
      method: 'POST',
      token: tOps,
      body: {
        nombre: 'Pedro Almacén',
        email: 'pedro@empresa.com',
        password: 'pedro123',
        rol: 'operario'
      }
    });
    check(
      'crear operario de almacén → 201',
      operarioCreado.status === 201,
      JSON.stringify(operarioCreado.data)
    );
    const operarioId = operarioCreado.data.operario?.id;

    const opsLista = await req('/api/operaciones/pedidos', { token: tOps });
    check(
      'jefe ve pedidos para armar',
      opsLista.data.items?.some((p) => p.id === creado.data.pedido.id),
      JSON.stringify(opsLista.data.items)
    );
    const opsPedido = opsLista.data.items?.find(
      (p) => p.id === creado.data.pedido.id
    );
    check(
      'operaciones muestra vendedor del pedido',
      Boolean(opsPedido?.vendedor?.nombre),
      JSON.stringify(opsPedido?.vendedor)
    );
    check(
      'el listado de operaciones no trae el cliente',
      !opsLista.data.items?.some((p) => 'cliente' in p),
      JSON.stringify(opsPedido)
    );
    const opsDetalle = await req(
      `/api/operaciones/pedidos/${creado.data.pedido.id}`,
      { token: tOps }
    );
    check(
      'detalle de operaciones muestra vendedor',
      Boolean(opsDetalle.data.pedido?.vendedor?.nombre),
      JSON.stringify(opsDetalle.data.pedido?.vendedor)
    );
    check(
      'el detalle de operaciones no trae el cliente',
      !('cliente' in (opsDetalle.data.pedido || {})),
      JSON.stringify(opsDetalle.data.pedido)
    );

    const asignado = await req(
      `/api/operaciones/pedidos/${creado.data.pedido.id}/asignar`,
      {
        method: 'POST',
        token: tOps,
        body: { operario_id: operarioId }
      }
    );
    check(
      'asignar pedido a operario',
      asignado.status === 200 &&
        Number(asignado.data.pedido?.operario_id) === Number(operarioId),
      JSON.stringify(asignado.data)
    );

    const pedro = await req('/api/operaciones/auth/login', {
      method: 'POST',
      body: { usuario: 'PEDRO@EMPRESA.COM', password: 'pedro123' }
    });
    check(
      'login de operario (correo en mayúsculas)',
      pedro.status === 200,
      JSON.stringify(pedro.data)
    );
    const tPedro = pedro.data.token;

    const pedroLista = await req('/api/operaciones/pedidos', { token: tPedro });
    check(
      'operario ve solo su pedido asignado',
      pedroLista.data.total === 1 &&
        pedroLista.data.items?.[0]?.id === creado.data.pedido.id,
      JSON.stringify(pedroLista.data)
    );
    check(
      'operario ve la hora de asignación',
      Boolean(pedroLista.data.items?.[0]?.asignado_en),
      JSON.stringify(pedroLista.data.items?.[0])
    );
    check(
      'operario no puede asignar → 403',
      (
        await req(`/api/operaciones/pedidos/${creado.data.pedido.id}/asignar`, {
          method: 'POST',
          token: tPedro,
          body: { operario_id: operarioId }
        })
      ).status === 403
    );
    check(
      'operario no puede ver operarios → 403',
      (await req('/api/operaciones/operarios', { token: tPedro })).status === 403
    );

    const iniciado = await req(
      `/api/operaciones/pedidos/${creado.data.pedido.id}/iniciar`,
      { method: 'POST', token: tPedro }
    );
    check(
      'iniciar armado → en proceso',
      iniciado.status === 200 && iniciado.data.pedido?.estado === 'en_proceso',
      JSON.stringify(iniciado.data)
    );
    const itemsOps = iniciado.data.pedido?.items || [];
    check('operaciones crea un ítem por línea', itemsOps.length === 2, `=${itemsOps.length}`);

    let ultimo = iniciado;
    for (const item of itemsOps) {
      ultimo = await req(
        `/api/operaciones/pedidos/${creado.data.pedido.id}/items/${item.id}/validar`,
        { method: 'POST', token: tPedro, body: { validado: true } }
      );
      check(
        `validar ítem ${item.linea}`,
        ultimo.status === 200 &&
          ultimo.data.pedido?.items?.find((x) => x.id === item.id)?.validado ===
            true,
        JSON.stringify(ultimo.data)
      );
    }
    check(
      'pedido armado al validar todo',
      ultimo.data.pedido?.estado === 'armado',
      JSON.stringify(ultimo.data.pedido)
    );
    check(
      'tiempo por pedido registrado',
      Number(ultimo.data.pedido?.duracion_segundos) >= 0,
      `=${ultimo.data.pedido?.duracion_segundos}`
    );
    check(
      'tiempo por ítem registrado',
      (ultimo.data.pedido?.items || []).every(
        (i) => i.duracion_segundos !== null
      ),
      JSON.stringify(ultimo.data.pedido?.items)
    );

    check(
      'operario no puede ver reportes → 403',
      (await req('/api/operaciones/reportes', { token: tPedro })).status === 403
    );
    const reporteOps = await req(
      '/api/operaciones/reportes?desde=2020-01-01&hasta=2099-12-31',
      { token: tOps }
    );
    check(
      'reporte de tiempos incluye el pedido',
      reporteOps.status === 200 &&
        reporteOps.data.pedidos?.some((p) => p.numero === numero),
      JSON.stringify(reporteOps.data.resumen)
    );
    check(
      'reporte de operaciones muestra vendedor',
      Boolean(
        reporteOps.data.pedidos?.find((p) => p.numero === numero)?.vendedor
      ),
      JSON.stringify(reporteOps.data.pedidos?.[0])
    );
    check(
      'ni lista ni reporte muestran el cliente',
      !reporteOps.data.pedidos?.some((p) => 'cliente' in p),
      JSON.stringify(reporteOps.data.pedidos?.[0])
    );

    const corteOps = await req('/api/operaciones/corte?fecha=2026-12-01', {
      token: tOps
    });
    check(
      'corte de turno en operaciones',
      corteOps.status === 200 &&
        Array.isArray(corteOps.data.turnos) &&
        corteOps.data.turnos.length === 2 &&
        corteOps.data.turnos[0].id === 'manana' &&
        corteOps.data.turnos[1].id === 'tarde' &&
        corteOps.data.fecha === '2026-12-01',
      JSON.stringify(corteOps.data)
    );
    check(
      'operario no puede ver el corte → 403',
      (await req('/api/operaciones/corte?fecha=2026-12-01', { token: tPedro }))
        .status === 403
    );
    check(
      'corte con fecha inválida → 400',
      (await req('/api/operaciones/corte?fecha=ayer', { token: tOps }))
        .status === 400
    );

    const equipoOps = await req('/api/operaciones/operarios', { token: tOps });
    const pedroStats = equipoOps.data.items?.find(
      (o) => o.id === operarioId
    );
    check(
      'operario muestra pedidos armados y tiempo promedio',
      Boolean(
        pedroStats &&
          Number(pedroStats.armados) >= 1 &&
          Number.isFinite(Number(pedroStats.tiempo_promedio_segundos))
      ),
      JSON.stringify(pedroStats)
    );

    const cambio = await req(`/api/pedidos/${creado.data.pedido.id}/estado`, {
      method: 'PATCH',
      token: tAdmin,
      body: { estado: 'pendiente' }
    });
    check(
      'admin cambia estado a pendiente',
      cambio.data.pedido?.estado === 'pendiente',
      JSON.stringify(cambio.data)
    );

    const bloqueo = await req(`/api/pedidos/${creado.data.pedido.id}/estado`, {
      method: 'PATCH',
      token: tCarlos,
      body: { estado: 'rechazado' }
    });
    check('vendedor no puede cambiar estado → 403', bloqueo.status === 403, `=${bloqueo.status}`);

    const dash = await req('/api/dashboard', { token: tAdmin });
    check('dashboard con conteos', Number(dash.data.clientes) === 6, JSON.stringify(dash.data));

    const dashVendedor = await req('/api/dashboard', { token: tCarlos });
    check(
      'dashboard del vendedor con sus propios clientes',
      Number(dashVendedor.data.clientes) === 3 &&
        Number(dashVendedor.data.pedidos_mes) === 1,
      JSON.stringify(dashVendedor.data)
    );

    const pedidoA2 = await pool.query(
      'select trn_documento, trn_status, trn_rifcliente, trn_vendedorasignado, trn_totalneto from a2_test.arc_transacciones'
    );
    check('pedido escrito en arc_transacciones', pedidoA2.rows.length === 1, `=${pedidoA2.rows.length}`);
    console.log('     fila A2:', JSON.stringify(pedidoA2.rows[0]));

    const detalleA2 = await pool.query(
      'select dtv_codigo, dtv_linea, dtv_cantidad, dtv_preciodeventa, dtv_clienteproveedor from a2_test.arc_detalletranvtas order by dtv_linea'
    );
    check('detalle escrito en arc_detalletranvtas', detalleA2.rows.length === 2, `=${detalleA2.rows.length}`);
    console.log('     fila A2:', JSON.stringify(detalleA2.rows[0]));

    // --- Faltantes, validación del jefe y nota de entrega ----------------
    const pedidoFaltante = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        items: [
          { producto_id: p1?.id, cantidad: 1, precio: Number(p1?.precio) },
          { producto_id: p5?.id, cantidad: 1, precio: Number(p5?.precio) || 80 }
        ]
      }
    });
    check(
      'crear pedido para faltante → 201',
      pedidoFaltante.status === 201,
      JSON.stringify(pedidoFaltante.data)
    );
    const idFaltante = pedidoFaltante.data?.pedido?.id;

    const asignadoFaltante = await req(
      `/api/operaciones/pedidos/${idFaltante}/asignar`,
      {
        method: 'POST',
        token: tOps,
        body: { operario_id: operarioId }
      }
    );
    check(
      'asignar pedido de faltante',
      asignadoFaltante.status === 200,
      JSON.stringify(asignadoFaltante.data)
    );

    const iniciadoFaltante = await req(
      `/api/operaciones/pedidos/${idFaltante}/iniciar`,
      { method: 'POST', token: tPedro }
    );
    const itemsFaltante = iniciadoFaltante.data?.pedido?.items || [];
    check(
      'iniciar pedido de faltante',
      iniciadoFaltante.status === 200 && itemsFaltante.length === 2,
      JSON.stringify(iniciadoFaltante.data)
    );

    await req(
      `/api/operaciones/pedidos/${idFaltante}/items/${itemsFaltante[0]?.id}/validar`,
      { method: 'POST', token: tPedro, body: { validado: true } }
    );

    const faltante = await req(
      `/api/operaciones/pedidos/${idFaltante}/items/${itemsFaltante[1]?.id}/faltante`,
      {
        method: 'POST',
        token: tPedro,
        body: {
          faltante: true,
          motivo: 'Sin existencia en almacén'
        }
      }
    );
    check(
      'reportar ítem faltante cierra el pedido como armado',
      faltante.status === 200 &&
        faltante.data.pedido?.items_faltantes === 1 &&
        faltante.data.pedido?.estado === 'armado' &&
        faltante.data.pedido?.fase === 'armado',
      JSON.stringify(faltante.data)
    );

    const filtroFaltantes = await req(
      '/api/operaciones/pedidos?faltantes=1',
      { token: tOps }
    );
    check(
      'filtro de pedidos con faltantes',
      filtroFaltantes.data.items?.some((p) => p.id === idFaltante),
      JSON.stringify(filtroFaltantes.data.items)
    );

    check(
      'operario no puede validar como jefe → 403',
      (
        await req(`/api/operaciones/pedidos/${idFaltante}/validar-jefe`, {
          method: 'POST',
          token: tPedro
        })
      ).status === 403
    );

    const validadoJefe = await req(
      `/api/operaciones/pedidos/${idFaltante}/validar-jefe`,
      { method: 'POST', token: tOps }
    );
    check(
      'jefe valida el pedido armado con faltante',
      validadoJefe.status === 200 &&
        validadoJefe.data.pedido?.fase === 'validado' &&
        Boolean(validadoJefe.data.pedido?.validado_en) &&
        validadoJefe.data.pedido?.items_faltantes === 1,
      JSON.stringify(validadoJefe.data)
    );

    check(
      'operario no puede totalizar → 403',
      (
        await req(`/api/operaciones/pedidos/${idFaltante}/totalizar`, {
          method: 'POST',
          token: tPedro
        })
      ).status === 403
    );

    const reporteFaltante = await req(
      '/api/operaciones/reportes?desde=2020-01-01&hasta=2099-12-31',
      { token: tOps }
    );
    check(
      'reporte muestra pedido validado y faltante',
      reporteFaltante.data.pedidos?.some(
        (p) =>
          p.numero === pedidoFaltante.data?.pedido?.numero &&
          p.fase === 'validado' &&
          Boolean(p.validado_en)
      ) &&
        reporteFaltante.data.items?.some(
          (i) =>
            i.numero === pedidoFaltante.data?.pedido?.numero &&
            i.faltante === true
        ),
      JSON.stringify(reporteFaltante.data.resumen)
    );

    check(
      'operario no puede ver la nota de entrega → 403',
      (
        await req(`/api/operaciones/pedidos/${idFaltante}/nota-entrega`, {
          token: tPedro
        })
      ).status === 403
    );

    const nota = await req(
      `/api/operaciones/pedidos/${idFaltante}/nota-entrega`,
      { token: tOps }
    );
    check(
      'nota de entrega con precios y faltante pendiente',
      nota.status === 200 &&
        (nota.data.pedido?.detalles || []).length === 2 &&
        nota.data.pedido?.detalles?.some((d) => d.faltante) &&
        typeof nota.data.pedido?.total !== 'undefined',
      JSON.stringify(nota.data).slice(0, 400)
    );

    const totalizado = await req(
      `/api/operaciones/pedidos/${idFaltante}/totalizar`,
      { method: 'POST', token: tOps }
    );
    check(
      'jefe totaliza el pedido → entregado',
      totalizado.status === 200 &&
        totalizado.data.pedido?.fase === 'entregado' &&
        Boolean(totalizado.data.pedido?.entregado_en) &&
        totalizado.data.pedido?.items_faltantes === 1,
      JSON.stringify(totalizado.data)
    );

    const reporteEntrega = await req(
      '/api/operaciones/reportes?desde=2020-01-01&hasta=2099-12-31',
      { token: tOps }
    );
    check(
      'resumen cuenta entregados, validados y promedios',
      Number(reporteEntrega.data.resumen?.entregados) >= 1 &&
        Number(reporteEntrega.data.resumen?.validados) >= 1 &&
        typeof reporteEntrega.data.resumen?.tiempo_promedio_preparacion_segundos !==
          'undefined' &&
        typeof reporteEntrega.data.resumen?.tiempo_promedio_entrega_segundos !==
          'undefined',
      JSON.stringify(reporteEntrega.data.resumen)
    );

    check(
      'validar dos veces → 409',
      (
        await req(`/api/operaciones/pedidos/${idFaltante}/validar-jefe`, {
          method: 'POST',
          token: tOps
        })
      ).status === 409
    );

    // --- Precios por lista del cliente (cli_preciodefecto) ---------------
    const cli2 = clientes.data.items.find((x) => x.codigo === 'C-0002');
    const det2 = await req(`/api/clientes/${cli2?.id}`, { token: tAdmin });
    check(
      'cliente de lista 2 trae precios especiales',
      (det2.data.precios || []).length > 0,
      `=${det2.data.precios?.length}`
    );
    const esperado = Math.round(Number(p1.precio) * 0.92 * 100) / 100;
    const esp = (det2.data.precios || []).find((x) => Number(x.producto_id) === Number(p1.id));
    check('precio especial = lista general x 0.92', Number(esp?.precio) === esperado, `=${esp?.precio} esperado=${esperado}`);

    const pedido2 = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli2?.id,
        items: [{ producto_id: p1?.id, cantidad: 1, descuento: 0, precio: Number(p1.precio) }]
      }
    });
    check('pedido con precio especial → 201', pedido2.status === 201, JSON.stringify(pedido2.data));
    check(
      'subtotal usa el precio especial (no el de lista)',
      Number(pedido2.data?.totales?.subtotal) === esperado,
      `=${pedido2.data?.totales?.subtotal} esperado=${esperado}`
    );
    check(
      'cliente de lista 1 no recibe precios especiales',
      (cli1.data.precios || []).length === 0,
      `=${cli1.data.precios?.length}`
    );

    // --- Reportes --------------------------------------------------------
    const maria = await req('/api/auth/login', {
      method: 'POST',
      body: { usuario: 'maria@empresa.com', password: 'vendedor123' }
    });
    check('login de María para reportes', maria.status === 200);
    const pedidoMaria = await req('/api/pedidos', {
      method: 'POST',
      token: maria.data.token,
      body: {
        cliente_id: cli3?.id,
        items: [{ producto_id: p1?.id, cantidad: 1, descuento: 0, precio }]
      }
    });
    check(
      'pedido de otro vendedor para reportes → 201',
      pedidoMaria.status === 201,
      JSON.stringify(pedidoMaria.data)
    );

    const repDesde = encodeURIComponent(
      new Date(Date.now() - 30 * 86400000).toISOString()
    );
    const repHasta = encodeURIComponent(
      new Date(Date.now() + 86400000).toISOString()
    );
    const repAdmin = await req(`/api/reportes?desde=${repDesde}&hasta=${repHasta}`, {
      token: tAdmin
    });
    check('reporte admin → 200', repAdmin.status === 200, JSON.stringify(repAdmin.data).slice(0, 120));
    check(
      'reporte con pedidos, items y total',
      repAdmin.data?.resumen?.pedidos > 0 &&
        repAdmin.data?.resumen?.items > 0 &&
        repAdmin.data?.resumen?.total > 0,
      JSON.stringify(repAdmin.data?.resumen)
    );
    check(
      'reporte incluye datos de la empresa para el informe',
      Boolean(repAdmin.data?.empresa?.descripcion && repAdmin.data?.empresa?.idfiscal),
      JSON.stringify(repAdmin.data?.empresa)
    );

    const hoyYmd = new Date().toISOString().slice(0, 10);
    const corteAdmin = await req(
      `/api/reportes/corte?fecha=${encodeURIComponent(hoyYmd)}`,
      { token: tAdmin }
    );
    check(
      'corte de turno para admin',
      corteAdmin.status === 200 &&
        corteAdmin.data.fecha === hoyYmd &&
        Array.isArray(corteAdmin.data.turnos) &&
        corteAdmin.data.turnos.length === 2 &&
        corteAdmin.data.turnos[0].id === 'manana' &&
        corteAdmin.data.turnos[0].etiqueta.includes('7:00') &&
        corteAdmin.data.turnos[1].id === 'tarde' &&
        Array.isArray(corteAdmin.data.turnos[0].pedidos),
      JSON.stringify(corteAdmin.data)
    );
    const corteVendedor = await req(
      `/api/reportes/corte?fecha=${encodeURIComponent(hoyYmd)}`,
      { token: tCarlos }
    );
    check(
      'corte de turno también para el vendedor',
      corteVendedor.status === 200 &&
        corteVendedor.data.turnos?.length === 2,
      JSON.stringify(corteVendedor.data)
    );
    check(
      'corte de turno sin token → 401',
      (await req(`/api/reportes/corte?fecha=${encodeURIComponent(hoyYmd)}`))
        .status === 401
    );
    check(
      'corte de turno con fecha inválida → 400',
      (await req('/api/reportes/corte?fecha=no-es-fecha', { token: tAdmin }))
        .status === 400
    );
    check(
      'reporte con series diaria, semanal y mensual',
      (repAdmin.data?.series?.dia || []).length > 0 &&
        (repAdmin.data?.series?.semana || []).length > 0 &&
        (repAdmin.data?.series?.mes || []).length > 0
    );
    check(
      'reporte por producto',
      (repAdmin.data?.productos || []).length > 0,
      `=${repAdmin.data?.productos?.length}`
    );
    check(
      'reporte por cliente',
      (repAdmin.data?.clientes || []).length > 0,
      `=${repAdmin.data?.clientes?.length}`
    );
    check(
      'reporte por estado y vendedor',
      (repAdmin.data?.estados || []).length > 0 &&
        (repAdmin.data?.vendedores || []).length > 0
    );

    const repVendedor = await req(
      `/api/reportes?desde=${repDesde}&hasta=${repHasta}`,
      { token: tCarlos }
    );
    check(
      'vendedor ve menos pedidos que el admin',
      repVendedor.status === 200 &&
        repVendedor.data?.resumen?.pedidos < repAdmin.data?.resumen?.pedidos,
      `vend=${repVendedor.data?.resumen?.pedidos} admin=${repAdmin.data?.resumen?.pedidos}`
    );

    const repInvalido = await req(`/api/reportes?desde=${repHasta}&hasta=${repDesde}`, {
      token: tAdmin
    });
    check('reporte con rango invertido → 400', repInvalido.status === 400, `=${repInvalido.status}`);

    // --- Configuración (solo administradores) ---------------------------
    const sinTok = await req('/api/settings/empresa');
    check('configuración sin token → 401', sinTok.status === 401, `=${sinTok.status}`);

    const comoVendedor = await req('/api/settings/empresa', { token: tCarlos });
    check('configuración como vendedor → 403', comoVendedor.status === 403, `=${comoVendedor.status}`);

    const emp = await req('/api/settings/empresa', { token: tAdmin });
    check(
      'admin consulta la empresa',
      emp.status === 200 && Boolean(emp.data?.codigo),
      `=${emp.status} ${JSON.stringify(emp.data).slice(0, 90)}`
    );

    const tiposList = await req('/api/settings/tipos', { token: tAdmin });
    check(
      'tipos de operación listados',
      tiposList.status === 200 && (tiposList.data || []).length > 0,
      `=${tiposList.status}`
    );

    const cfg0 = await req('/api/settings/config', { token: tAdmin });
    check(
      'config con tipo de operación por defecto = 10 (Pedidos)',
      cfg0.status === 200 && Number(cfg0.data?.tipo_operacion) === 10,
      `=${JSON.stringify(cfg0.data).slice(0, 120)}`
    );

    const cfgMala = await req('/api/settings/config', {
      method: 'PUT',
      token: tAdmin,
      body: { tipo_operacion: 9999 }
    });
    check('config con tipo inexistente → 400', cfgMala.status === 400, `=${cfgMala.status}`);

    const cfgOk = await req('/api/settings/config', {
      method: 'PUT',
      token: tAdmin,
      body: { tipo_operacion: 10, modulo_correlativo: 'Pedidos', lista_precios: 3 }
    });
    check(
      'config guardada como «configurado»',
      cfgOk.status === 200 && cfgOk.data?.fuentes?.tipo_operacion === 'configurado',
      `=${cfgOk.status} ${JSON.stringify(cfgOk.data?.fuentes)}`
    );
    check(
      'lista de precios guardada = 3',
      Number(cfgOk.data?.lista_precios) === 3,
      `=${cfgOk.data?.lista_precios}`
    );

    const tipoNuevo = await req('/api/settings/tipos', {
      method: 'POST',
      token: tAdmin,
      body: { descripcion: 'TIPO E2E', categoria: 'VENTA' }
    });
    check('crear tipo de operación', tipoNuevo.status === 200, `=${tipoNuevo.status}`);
    const tipoBorrar = await req(`/api/settings/tipos/${tipoNuevo.data}`, {
      method: 'DELETE',
      token: tAdmin
    });
    check('borrar tipo de operación', tipoBorrar.status === 200, `=${tipoBorrar.status}`);
    const tipoInexistente = await req('/api/settings/tipos/9999', { method: 'DELETE', token: tAdmin });
    check('borrar tipo inexistente → 400', tipoInexistente.status === 400, `=${tipoInexistente.status}`);

    const userNuevo = await req('/api/settings/usuarios', {
      method: 'POST',
      token: tAdmin,
      body: {
        codigo: '999',
        login: 'e2e@prueba.com',
        nombre: 'Usuario E2E',
        rol: 'vendedor',
        password: 'clave1234'
      }
    });
    check('crear usuario', userNuevo.status === 200, `=${userNuevo.status} ${JSON.stringify(userNuevo.data).slice(0, 80)}`);
    const authNuevo = await pool.query(
      'select usr_auth_id from a2_test.arc_users where usr_idauto = $1',
      [userNuevo.data]
    );
    check(
      'usuario nuevo con usr_auth_id',
      Boolean(authNuevo.rows[0]?.usr_auth_id),
      `=${authNuevo.rows[0]?.usr_auth_id}`
    );

    const loginNuevo = await req('/api/auth/login', {
      method: 'POST',
      body: { usuario: 'e2e@prueba.com', password: 'clave1234' }
    });
    check('el usuario nuevo puede entrar', loginNuevo.status === 200, `=${loginNuevo.status}`);

    const claveNueva = await req(`/api/settings/usuarios/${userNuevo.data}/password`, {
      method: 'PUT',
      token: tAdmin,
      body: { password: 'clave4321' }
    });
    check('cambiar contraseña', claveNueva.status === 200, `=${claveNueva.status}`);
    const loginClave = await req('/api/auth/login', {
      method: 'POST',
      body: { usuario: 'e2e@prueba.com', password: 'clave4321' }
    });
    check('entra con la contraseña nueva', loginClave.status === 200, `=${loginClave.status}`);

    const userBorrar = await req(`/api/settings/usuarios/${userNuevo.data}`, {
      method: 'DELETE',
      token: tAdmin
    });
    check('borrar usuario', userBorrar.status === 200, `=${userBorrar.status}`);
    const loginBorrado = await req('/api/auth/login', {
      method: 'POST',
      body: { usuario: 'e2e@prueba.com', password: 'clave4321' }
    });
    check('el usuario borrado ya no entra', loginBorrado.status === 401, `=${loginBorrado.status}`);

    const corr = await req('/api/settings/correlativos', { token: tAdmin });
    check(
      'correlativos listados',
      corr.status === 200 && (corr.data || []).length > 0,
      `=${corr.status}`
    );
    check(
      'el correlativo de Pedidos tiene próximo ≥ 1',
      (corr.data || []).some((c) => c.modulo === 'Pedidos' && c.proximo >= 1),
      JSON.stringify((corr.data || [])[0])
    );

    // --- Registro de cliente nuevo desde la web --------------------------
    const nuevo = await req('/api/clientes', {
      method: 'POST',
      token: tCarlos,
      body: {
        nombre: 'Cliente Web E2E',
        rif: 'J-99999999-1',
        telefono: '0212-0000000',
        direccion: 'Calle de prueba 1',
        correo: 'nuevo@correo.com',
        estado: 'activo',
        tipo_contribuyente: 'especial',
        moneda: 'USD'
      }
    });
    check('registrar cliente nuevo → 201', nuevo.status === 201, JSON.stringify(nuevo.data));
    check(
      'cliente nuevo con correo, tipo de contribuyente y estado',
      nuevo.data.cliente?.correo === 'nuevo@correo.com' &&
        nuevo.data.cliente?.tipo_contribuyente === 'especial' &&
        nuevo.data.cliente?.activo === true,
      JSON.stringify(nuevo.data.cliente)
    );
    check('código de cliente generado', Boolean(nuevo.data.cliente?.codigo), `=${nuevo.data.cliente?.codigo}`);

    const duplicado = await req('/api/clientes', {
      method: 'POST',
      token: tCarlos,
      body: { nombre: 'Otro nombre', rif: 'J-99999999-1' }
    });
    check('RIF duplicado → 409', duplicado.status === 409, `=${duplicado.status}`);

    const busquedaNuevo = await req('/api/clientes?q=Cliente Web E2E', {
      token: tAdmin
    });
    check(
      'cliente nuevo aparece en la búsqueda',
      (busquedaNuevo.data.items || []).some((x) => x.rif === 'J-99999999-1')
    );

    // --- Selector de listas de precios (mayor = lista 3, mayor Bs = 4) --
    const prodLista2 = await req('/api/productos?q=P-1001&lista=2', { token: tAdmin });
    const p1lista2 = prodLista2.data.items.find((x) => x.codigo === 'P-1001');
    const esperadoLista2 = Math.round(Number(p1.precio) * 0.92 * 100) / 100;
    check(
      'catálogo con lista 2 devuelve su precio',
      Number(p1lista2?.precio) === esperadoLista2,
      `=${p1lista2?.precio} esperado=${esperadoLista2}`
    );

    const esperadoLista3 = Math.round(Number(p1.precio) * 0.90 * 100) / 100;
    const pedidoLista = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        lista: 3,
        items: [{ producto_id: p1?.id, cantidad: 1, precio: Number(p1.precio) }]
      }
    });
    check(
      'pedido con lista 3 usa el precio mayor',
      pedidoLista.status === 201 &&
        Number(pedidoLista.data?.totales?.subtotal) === esperadoLista3,
      `=${pedidoLista.data?.totales?.subtotal} esperado=${esperadoLista3}`
    );

    // --- Mapeo A2 de la cabecera y el detalle ---------------------------
    const mapeo = await pool.query(
      `select trn_autoincrement, trn_documento, trn_status, trn_moneda, trn_factorcambio,
              trn_depositosource, trn_totalitemsinicial, trn_responsable,
              trn_personacontacto, trn_telefonocontacto, trn_tipoprecio,
              trn_serie, trn_machinename, trn_visible, trn_base_autoincrement,
              trn_sync_status
         from a2_test.arc_transacciones
        where trn_id_auto = $1`,
      [pedidoLista.data.pedido.id]
    );
    const hm = mapeo.rows[0];
    check(
      'mapeo: moneda, depósito, serie y máquina',
      Number(hm?.trn_moneda) === 2 &&
        Number(hm?.trn_depositosource) === 1 &&
        hm?.trn_serie === 'WEB' &&
        hm?.trn_machinename === 'WEB',
      JSON.stringify(hm)
    );
    check(
      'mapeo: estado inicial 4 y tipo de precio 2',
      Number(hm?.trn_status) === 4 && Number(hm?.trn_tipoprecio) === 2,
      `status=${hm?.trn_status} tipo=${hm?.trn_tipoprecio}`
    );
    check(
      'mapeo: items iniciales, responsable y contacto del cliente',
      Number(hm?.trn_totalitemsinicial) === 1 &&
        Boolean(hm?.trn_responsable) &&
        Boolean(hm?.trn_personacontacto) &&
        Boolean(hm?.trn_telefonocontacto),
      JSON.stringify(hm)
    );

    const mapeoDetalle = await pool.query(
      `select dtv_operacion_autoincrement, dtv_autoincrement, dtv_linea,
              dtv_status, dtv_impuesto1, dtv_montoimpuesto1,
              dtv_preciocondescuento, dtv_preciodeventa
         from a2_test.arc_detalletranvtas
        where dtv_operacion_autoincrement = $1 and dtv_documento = $2
        order by dtv_linea`,
      [hm?.trn_autoincrement, hm?.trn_documento]
    );
    const dm = mapeoDetalle.rows[0];
    check(
      'mapeo: detalle enlazado al encabezado con autoincrement propio',
      Number(dm?.dtv_operacion_autoincrement) === Number(hm?.trn_autoincrement) &&
        Number(dm?.dtv_autoincrement) !== Number(hm?.trn_autoincrement),
      JSON.stringify(dm)
    );
    check(
      'mapeo: línea 0, estado 4 e impuesto 16',
      Number(dm?.dtv_linea) === 0 &&
        Number(dm?.dtv_status) === 4 &&
        Number(dm?.dtv_impuesto1) === 16,
      JSON.stringify(dm)
    );
    check(
      'mapeo: impuesto por unidad y precio de venta con impuesto',
      Math.abs(
        Number(dm?.dtv_montoimpuesto1) - Number(dm?.dtv_preciocondescuento) * 0.16
      ) < 0.0002 &&
        Math.abs(
          Number(dm?.dtv_preciodeventa) -
            (Number(dm?.dtv_preciocondescuento) + Number(dm?.dtv_montoimpuesto1))
        ) < 0.0002,
      JSON.stringify(dm)
    );
    check(
      'mapeo: el pedido nace pendiente de sincronizar',
      hm?.trn_sync_status === false,
      `=${hm?.trn_sync_status}`
    );

    await pool.query(
      'update a2_test.arc_transacciones set trn_sync_status = true where trn_id_auto = $1',
      [pedidoLista.data.pedido.id]
    );
    const bloqueoSync = await req(
      `/api/pedidos/${pedidoLista.data.pedido.id}/estado`,
      { method: 'PATCH', token: tAdmin, body: { estado: 'pendiente' } }
    );
    check(
      'pedido sincronizado no se puede modificar → 409',
      bloqueoSync.status === 409,
      `=${bloqueoSync.status}`
    );

    const detalleLista = await req(`/api/clientes/${cli2?.id}?lista=4`, {
      token: tAdmin
    });
    check(
      'lista manual desactiva los precios negociados del cliente',
      (detalleLista.data.precios || []).length === 0,
      `=${detalleLista.data.precios?.length}`
    );

    // --- Presupuestos (tipo 9) -----------------------------------------
    const presupuesto = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        tipo: 9,
        lista: 3,
        items: [{ producto_id: p1?.id, cantidad: 1, precio: Number(p1.precio) }]
      }
    });
    check(
      'crear presupuesto → 201',
      presupuesto.status === 201,
      JSON.stringify(presupuesto.data)
    );
    check(
      'presupuesto con tipo 9 y estado tránsito',
      Number(presupuesto.data?.pedido?.tipo) === 9 &&
        presupuesto.data?.pedido?.estado === 'transito',
      JSON.stringify(presupuesto.data?.pedido)
    );

    const preCab = await pool.query(
      `select trn_tipo, trn_status, trn_documento, trn_sync_status, trn_autoincrement
         from a2_test.arc_transacciones where trn_id_auto = $1`,
      [presupuesto.data.pedido.id]
    );
    const pc = preCab.rows[0];
    check(
      'presupuesto en cabecera: tipo 9, estado 4 y pendiente de sincronizar',
      Number(pc?.trn_tipo) === 9 &&
        Number(pc?.trn_status) === 4 &&
        pc?.trn_sync_status === false,
      JSON.stringify(pc)
    );

    const preDet = await pool.query(
      `select dtv_tipooperacion, dtv_operacion_autoincrement, dtv_autoincrement,
              dtv_linea, dtv_status
         from a2_test.arc_detalletranvtas
        where dtv_operacion_autoincrement = $1 and dtv_documento = $2`,
      [pc?.trn_autoincrement, pc?.trn_documento]
    );
    check(
      'detalle del presupuesto tipo 9 y enlazado',
      preDet.rows.length === 1 &&
        Number(preDet.rows[0].dtv_tipooperacion) === 9 &&
        Number(preDet.rows[0].dtv_operacion_autoincrement) ===
          Number(pc?.trn_autoincrement) &&
        Number(preDet.rows[0].dtv_linea) === 0,
      JSON.stringify(preDet.rows)
    );

    const listaPresupuestos = await req('/api/pedidos?tipo=9', { token: tCarlos });
    check(
      'historial filtra solo presupuestos',
      (listaPresupuestos.data.items || []).some(
        (x) => x.id === presupuesto.data.pedido.id
      ) && (listaPresupuestos.data.items || []).every((x) => Number(x.tipo) === 9)
    );

    const tipoInvalido = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        tipo: 7,
        items: [{ producto_id: p1?.id, cantidad: 1, precio: Number(p1.precio) }]
      }
    });
    check('tipo de documento inválido → 400', tipoInvalido.status === 400, `=${tipoInvalido.status}`);

    // --- Columna Detal/Mayor y disponibilidad ---------------------------
    const prodDetal = await req('/api/productos?q=P-1001&lista=1', {
      token: tAdmin
    });
    const pv = prodDetal.data.items.find((x) => x.codigo === 'P-1001');
    check(
      'catálogo devuelve Detal, Mayor, existencia y disponible',
      Number(pv?.precio_detal) === Number(p1.precio) &&
        Number(pv?.precio_mayor) === Math.round(Number(p1.precio) * 0.9 * 100) / 100 &&
        Number(pv?.existencia) > 0 &&
        Number(pv?.disponible) >= 0,
      JSON.stringify(pv)
    );

    const disponible = Number(pv?.disponible);
    const sobreventa = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        tipo: 10,
        lista: 1,
        items: [
          {
            producto_id: p1?.id,
            cantidad: disponible + 1000,
            precio: Number(p1.precio)
          }
        ]
      }
    });
    check(
      'pedido que supera la disponibilidad → 400',
      sobreventa.status === 400,
      `=${sobreventa.status} ${JSON.stringify(sobreventa.data)}`
    );

    const presupuestoSinStock = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        tipo: 9,
        lista: 1,
        items: [
          {
            producto_id: p1?.id,
            cantidad: disponible + 1000,
            precio: Number(p1.precio)
          }
        ]
      }
    });
    check(
      'presupuesto no valida existencia → 201',
      presupuestoSinStock.status === 201,
      `=${presupuestoSinStock.status}`
    );

    // --- Debitar existencia al procesar un pedido -----------------------
    const stockAntes = await pool.query(
      `select coalesce(sum(exa_existencia), 0) as n
         from a2_test.arc_existencia_actual
        where exa_codigoproducto = 'P-1005' and exa_codigodeposito = 1`
    );
    const pedidoProcesar = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        tipo: 10,
        lista: 1,
        items: [
          { producto_id: p5?.id, cantidad: 1, precio: Number(p5.precio) }
        ]
      }
    });
    check(
      'crear pedido para procesar → 201',
      pedidoProcesar.status === 201,
      JSON.stringify(pedidoProcesar.data)
    );
    const procesado = await req(
      `/api/pedidos/${pedidoProcesar.data.pedido.id}/estado`,
      { method: 'PATCH', token: tAdmin, body: { estado: 'procesada' } }
    );
    check(
      'marcar pedido como procesada',
      procesado.status === 200 && procesado.data?.pedido?.estado === 'procesada',
      JSON.stringify(procesado.data)
    );
    const stockDespues = await pool.query(
      `select coalesce(sum(exa_existencia), 0) as n
         from a2_test.arc_existencia_actual
        where exa_codigoproducto = 'P-1005' and exa_codigodeposito = 1`
    );
    check(
      'la existencia real se debitó al procesar',
      Number(stockAntes.rows[0].n) - Number(stockDespues.rows[0].n) === 1,
      `antes=${stockAntes.rows[0].n} despues=${stockDespues.rows[0].n}`
    );
    const reprocesar = await req(
      `/api/pedidos/${pedidoProcesar.data.pedido.id}/estado`,
      { method: 'PATCH', token: tAdmin, body: { estado: 'pendiente' } }
    );
    check(
      'pedido procesado no se puede volver a modificar → 409',
      reprocesar.status === 409,
      `=${reprocesar.status}`
    );

    // --- Interruptor temporal de precios en cero ------------------------
    const ceroOn = await req('/api/settings/config', {
      method: 'PUT',
      token: tAdmin,
      body: { precios_cero: true }
    });
    check(
      'activar precios en cero',
      ceroOn.status === 200 && ceroOn.data?.precios_cero === true,
      JSON.stringify(ceroOn.data)
    );
    const prodCero = await req('/api/productos?q=P-1001&lista=1', {
      token: tAdmin
    });
    const pc0 = prodCero.data.items.find((x) => x.codigo === 'P-1001');
    check(
      'catálogo con precios en cero',
      Number(pc0?.precio) === 0 &&
        Number(pc0?.precio_detal) === 0 &&
        Number(pc0?.precio_mayor) === 0,
      JSON.stringify(pc0)
    );
    const pedidoCero = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        tipo: 10,
        lista: 1,
        items: [{ producto_id: p1?.id, cantidad: 1, precio: Number(p1.precio) }]
      }
    });
    check(
      'pedido con pantalla en cero → 201 y precio real guardado',
      pedidoCero.status === 201 &&
        Number(pedidoCero.data?.totales?.total) > 0,
      JSON.stringify(pedidoCero.data?.totales)
    );
    const detalleCero = await pool.query(
      `select dtv_preciosindescuento, dtv_preciocondescuento,
              dtv_montoimpuesto1, dtv_preciodeventa
         from a2_test.arc_detalletranvtas
        where dtv_operacion_autoincrement = (
                select trn_autoincrement from a2_test.arc_transacciones
                 where trn_id_auto = $1)
          and dtv_documento = (
                select trn_documento from a2_test.arc_transacciones
                 where trn_id_auto = $1)`,
      [pedidoCero.data.pedido.id]
    );
    check(
      'detalle guardado con precio real aunque la pantalla esté en cero',
      detalleCero.rows.length === 1 &&
        Number(detalleCero.rows[0].dtv_preciosindescuento) > 0 &&
        Number(detalleCero.rows[0].dtv_preciocondescuento) > 0 &&
        Number(detalleCero.rows[0].dtv_montoimpuesto1) > 0 &&
        Number(detalleCero.rows[0].dtv_preciodeventa) > 0,
      JSON.stringify(detalleCero.rows)
    );
    await req('/api/settings/config', {
      method: 'PUT',
      token: tAdmin,
      body: { precios_cero: false }
    });

    const sinExistencia = productos.data.items.find(
      (x) => Number(x.existencia) === 0 && Number(x.precio) > 0
    );
    const pedidoSinExistencia = await req('/api/pedidos', {
      method: 'POST',
      token: tCarlos,
      body: {
        cliente_id: cli?.id,
        tipo: 10,
        lista: 1,
        items: [
          {
            producto_id: sinExistencia?.id,
            cantidad: 1,
            precio: Number(sinExistencia?.precio)
          }
        ]
      }
    });
    check(
      'pedido con producto sin existencia → 201',
      Boolean(sinExistencia) && pedidoSinExistencia.status === 201,
      JSON.stringify(pedidoSinExistencia.data)
    );
  } finally {
    servidor.kill();
    await new Promise((r) => setTimeout(r, 500));
  }

  console.log(`\nResultado: ${ok} correctas, ${mal} con error`);
  await pool.end();
  process.exit(mal === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error('FALLO GENERAL:', e);
  try {
    await pool.end();
  } catch {}
  process.exit(1);
});
