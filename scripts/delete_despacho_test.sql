-- Borra los pedidos de PRUEBA del módulo de Despacho.
-- Identifica por trn_documento LIKE 'PRUEBA-%' y limpia operación y despacho.
begin;

-- Despacho de los pedidos de prueba.
delete from app_despachos
 where trn_id_auto in (
   select trn_id_auto from arc_transacciones where trn_documento like 'PRUEBA-%'
 );

-- Ítems y operación de los pedidos de prueba.
delete from app_operaciones_items
 where operacion_id in (
   select o.id from app_operaciones_pedidos o
     join arc_transacciones t on t.trn_id_auto = o.trn_id_auto
    where t.trn_documento like 'PRUEBA-%'
 );

delete from app_operaciones_pedidos
 where trn_id_auto in (
   select trn_id_auto from arc_transacciones where trn_documento like 'PRUEBA-%'
 );

-- Transacciones de prueba.
delete from arc_transacciones where trn_documento like 'PRUEBA-%';

commit;
