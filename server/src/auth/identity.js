import { store, mode } from '../store/index.js';
import { opsStore } from '../store/operations.js';
import { userKey, parseUserKey } from './session.js';

// ---------------------------------------------------------------------------
// Identidad unificada: cada usuario vive en un módulo (scope) y `user_key`
// combina ambos:  'ventas:<arc_users.usr_idauto>' | 'ops:<app_operarios.id>'
// ---------------------------------------------------------------------------

// Un usuario del módulo de operaciones puede entrar a:
//  - /operaciones  si rol es 'jefe' u 'operario'
//  - /despacho     si rol es 'despacho' o 'jefe'
export const modulosDeUsuario = (user) => {
  if (user.scope === 'ventas') return ['ventas'];
  if (user.rol === 'jefe') return ['operaciones', 'despacho'];
  if (user.rol === 'despacho') return ['despacho'];
  return ['operaciones'];
};

export function publicUser(user) {
  if (!user) return null;
  if (user.scope === 'ventas') {
    return {
      id: user.id,
      scope: 'ventas',
      nombre: user.nombre,
      usuario: user.usuario,
      rol: user.rol
    };
  }
  return {
    id: user.id,
    scope: 'operaciones',
    nombre: user.nombre,
    email: user.email,
    rol: user.rol
  };
}

// Busca al usuario de un `user_key` y valida que siga activo.
export async function resolverUsuario(userKeyStr) {
  const p = parseUserKey(userKeyStr);
  if (!p || !Number.isFinite(p.id)) return null;

  if (p.scope === 'ventas') {
    const u = await store.getUserById(p.id);
    if (!u || !u.activo) return null;
    return {
      scope: 'ventas',
      id: Number(u.id),
      nombre: u.nombre,
      usuario: u.usuario,
      rol: u.rol
    };
  }

  if (p.scope === 'ops') {
    const o = await opsStore.findById(p.id);
    if (!o || !o.activo) return null;
    return {
      scope: 'operaciones',
      id: Number(o.id),
      nombre: o.nombre,
      email: o.email,
      rol: o.rol
    };
  }
  return null;
}

// Usuario de login por credenciales.
export async function loginVentas(usuario, password) {
  if (mode !== 'postgres') {
    const u = await store.findUserByLogin(usuario);
    if (!u) return null;
    const bcrypt = (await import('bcryptjs')).default;
    const ok = await bcrypt.compare(String(password), u.password_hash);
    if (!ok) return null;
    return { scope: 'ventas', id: Number(u.id), nombre: u.nombre, usuario: u.usuario, rol: u.rol };
  }
  const u = await store.findUserByLogin(usuario);
  if (!u) return null;
  const bcrypt = (await import('bcryptjs')).default;
  const ok = await bcrypt.compare(String(password), u.password_hash);
  if (!ok) return null;
  return { scope: 'ventas', id: Number(u.id), nombre: u.nombre, usuario: u.usuario, rol: u.rol };
}

export async function loginOperaciones(email, password) {
  const bcrypt = (await import('bcryptjs')).default;
  const o = await opsStore.findByEmail(String(email || '').trim());
  if (!o || !o.activo) return null;
  const ok = await bcrypt.compare(String(password), o.password_hash);
  if (!ok) return null;
  return { scope: 'operaciones', id: Number(o.id), nombre: o.nombre, email: o.email, rol: o.rol };
}

// Verifica en servidor que una credencial (passkey) puede usarse en un módulo.
export const puedeUsarModulo = (user, modulo) => modulosDeUsuario(user).includes(modulo);

export { userKey };

// Firma / tipo de sesión para exigir reautenticación precisa.
export const esOperaciones = (user) => user?.scope === 'operaciones';
