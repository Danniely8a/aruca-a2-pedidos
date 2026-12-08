// Organización semanal del transporte: cada día se atiende una zona.
// Lunes Guarenas-Guatire · Martes Oeste · Miércoles Este · Jueves Centro ·
// Viernes Mariches. (El calendario es editable desde la pantalla de Despacho.)
export const CALENDARIO_DEFAULT = [
  { dia: 1, nombre: 'Lunes', zona: 'Guarenas-Guatire' },
  { dia: 2, nombre: 'Martes', zona: 'Oeste' },
  { dia: 3, nombre: 'Miércoles', zona: 'Este' },
  { dia: 4, nombre: 'Jueves', zona: 'Centro' },
  { dia: 5, nombre: 'Viernes', zona: 'Mariches' }
];

// Zonas disponibles para asignar a un pedido aunque aún no tengan un día fijo
// en el calendario. Se suman siempre al selector de zona.
export const ZONAS_DISPONIBLES = [
  'Guarenas-Guatire',
  'Oeste',
  'Este',
  'Centro',
  'Mariches',
  'La Guaira',
  'Altos Mirandinos'
];

// Día de hoy (1=lunes … 5=viernes) o null si es fin de semana.
export function diaHoy() {
  const d = new Date().getDay();
  return d >= 1 && d <= 5 ? d : null;
}
