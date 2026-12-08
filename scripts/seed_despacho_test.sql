-- Pedidos de PRUEBA para el módulo de Despacho.
-- Se identifican por trn_documento LIKE 'PRUEBA-%'. Se borran con
-- delete_despacho_test.sql.
-- Nota: se desactiva temporalmente el trigger que reescribe el documento.

begin;

alter table arc_transacciones disable trigger trg_aplicar_prefijo_documento;

-- 1) Transacciones de prueba (tipo 10 = pedido). status 4.
insert into arc_transacciones
  (trn_documento, trn_tipo, trn_status, trn_responsable, trn_vendedorasignado,
   trn_fechaemision, trn_detalle)
values
  ('PRUEBA-01', 10, 4, '0000000005', '00008', now() - interval '2 hours',  'Pedido de prueba'),
  ('PRUEBA-02', 10, 4, '0000000001', '00009', now() - interval '3 hours',  'Pedido de prueba'),
  ('PRUEBA-03', 10, 4, '0000000003', '00007', now() - interval '5 hours',  'Pedido de prueba'),
  ('PRUEBA-04', 10, 4, '0000000005', '00010', now() - interval '8 hours',  'Pedido de prueba'),
  ('PRUEBA-05', 10, 4, '0000000001', '00008', now() - interval '1 day',    'Pedido de prueba'),
  ('PRUEBA-06', 10, 4, '0000000003', '00009', now() - interval '26 hours', 'Pedido de prueba');

alter table arc_transacciones enable trigger trg_aplicar_prefijo_documento;

-- 2) Operación de cada pedido (armado + validado).
insert into app_operaciones_pedidos
  (id, trn_id_auto, estado, asignado_en, iniciado_en, finalizado_en,
   validado_en, validado_por)
select
  (select coalesce(max(id),0) from app_operaciones_pedidos) + row_number() over (order by trn_id_auto),
  trn_id_auto, 'armado', now() - interval '1 day', now() - interval '6 hours',
  now() - interval '2 hours', now() - interval '1 hour', 1
from arc_transacciones
where trn_documento like 'PRUEBA-%';

-- 3) Registros de despacho según el caso.
-- PRUEBA-01,02 -> por recibir, sin zona (para asignar)
-- PRUEBA-03 -> en camino, zona Oeste (miércoles)
-- PRUEBA-04 -> entregado, zona Altos Mirandinos (jueves)
-- PRUEBA-05 -> entregado, zona Este (viernes)
-- PRUEBA-06 -> por recibir, zona Guarenas-Guatire (lunes)
insert into app_despachos (id, trn_id_auto, zona, despachador_id, recibido_en, entregado_en)
select
  (select coalesce(max(id),0) from app_despachos) + row_number() over (order by t.trn_id_auto),
  t.trn_id_auto,
  case t.trn_documento
    when 'PRUEBA-03' then 'Oeste'
    when 'PRUEBA-04' then 'Altos Mirandinos'
    when 'PRUEBA-05' then 'Este'
    when 'PRUEBA-06' then 'Guarenas-Guatire'
    else null
  end,
  (select id from app_operarios where email = 'leo@aruca.com' limit 1),
  case
    when t.trn_documento in ('PRUEBA-03','PRUEBA-04','PRUEBA-05','PRUEBA-06')
      then now() - interval '40 minutes'
    else null
  end,
  case
    when t.trn_documento in ('PRUEBA-04','PRUEBA-05')
      then now() - interval '10 minutes'
    else null
  end
from arc_transacciones t
where t.trn_documento like 'PRUEBA-%';

commit;
