// Organización semanal del transporte: cada día se atiende una zona.
// Lunes Guarenas-Guatire · Martes Oeste · Miércoles Este · Jueves Centro ·
// Viernes Mariches.
export const ZONAS = [
  'Guarenas-Guatire',
  'Oeste',
  'Este',
  'Centro',
  'Mariches'
];

export const CALENDARIO = [
  { dia: 1, nombre: 'Lunes', zona: 'Guarenas-Guatire' },
  { dia: 2, nombre: 'Martes', zona: 'Oeste' },
  { dia: 3, nombre: 'Miércoles', zona: 'Este' },
  { dia: 4, nombre: 'Jueves', zona: 'Centro' },
  { dia: 5, nombre: 'Viernes', zona: 'Mariches' }
];

// Devuelve el nombre de día (transporte) que corresponde a una zona.
export function diaDeZona(zona) {
  const z = String(zona || '').toLowerCase().trim();
  if (!z) return null;
  const match = CALENDARIO.find(
    (c) => c.zona.toLowerCase() === z || z.includes(c.zona.toLowerCase())
  );
  return match ? match.nombre : null;
}

// Día de hoy (1=lunes … 5=viernes) o null si es fin de semana.
export function diaHoy() {
  const d = new Date().getDay();
  return d >= 1 && d <= 5 ? d : null;
}
