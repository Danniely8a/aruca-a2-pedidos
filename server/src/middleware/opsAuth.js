// La autenticación de operaciones/despacho comparte la misma capa de sesiones
// que ventas (cookies HttpOnly, revocación en servidor, passkeys). Las
// funciones viven en ./auth.js y se reexportan aquí por compatibilidad.
export { signOpsToken, requireOpsAuth, requireJefe } from './auth.js';
