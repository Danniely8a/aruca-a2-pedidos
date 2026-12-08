// Zonas disponibles para asignar a un pedido. Se suman siempre al selector.
// (El calendario y qué zona va cada día se administra desde la pantalla de
// Despacho y se guarda en el servidor.)
export const ZONAS_DISPONIBLES = [
  'Guarenas-Guatire',
  'Mariches',
  'Antes de Plaza Venezuela',
  'Oeste',
  'Altos Mirandinos',
  'Este',
  'Eagle Transporte'
];

// Día de hoy (1=lunes … 5=viernes) o null si es fin de semana.
export function diaHoy() {
  const d = new Date().getDay();
  return d >= 1 && d <= 5 ? d : null;
}
