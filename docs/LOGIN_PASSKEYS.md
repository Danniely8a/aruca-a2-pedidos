# Login simplificado con sesión persistente y Passkeys (WebAuthn)

Documentación de la mejora de autenticación de **A2 Pedidos** (ventas), **A2 Almacén**
(operaciones) y **A2 Despacho**.

## 1. Resumen

- Se mantiene el login con usuario/correo y contraseña como alternativa siempre disponible.
- Se añade **sesión persistente** ("Mantener sesión iniciada") mediante **cookie HttpOnly**
  en lugar de guardar tokens en `localStorage`.
- Se añade **acceso mediante Passkeys (WebAuthn/FIDO2)**: huella, Face ID, reconocimiento
  facial, PIN, patrón, Windows Hello o gestor de passkeys. Lo decide el sistema operativo.
- Se añade la sección **«Mi perfil → Seguridad y acceso»** para configurar todo lo anterior.
- Tras el primer login por contraseña (si el dispositivo admite WebAuthn y el usuario no
  tiene passkeys) se ofrece la ventana **«Activa el acceso rápido»**; es opcional.
- Se añade **bloqueo de la aplicación** opcional (al reabrir / 1, 5 o 15 min de inactividad)
  con validación en el servidor (no es solo visual).

## 2. Arquitectura

### Backend (`server/`)

| Archivo | Responsabilidad |
|---|---|
| `src/securitySchema.js` | Crea (idempotente) las tablas `app_auth_*`, `app_user_passkeys` y `app_webauthn_challenges`. |
| `src/auth/session.js` | Dispositivos persistentes, sesiones (`jti`), cookies, revocación, reautenticación (step-up), prefs de bloqueo y rate limiting. |
| `src/auth/passkeys.js` | Registro/login/step-up WebAuthn con `@simplewebauthn/server`; challenges de un solo uso con expiración; validación de RP ID y orígenes. |
| `src/auth/identity.js` | Identidad unificada y reglas de acceso por módulo (ventas / operaciones / despacho). |
| `src/middleware/auth.js` | Middleware `requireAuth` (ventas), `requireOpsAuth` (almacén y despacho), `requireAdmin`, `requireReauth`. |
| `src/routes/auth.js` | Todos los endpoints de `/api/auth/*` y del login de operaciones `/api/operaciones/auth/*`. |

### Tablas nuevas (propias, no tocan las tablas `arc_*` del A2)

| Tabla | Contenido |
|---|---|
| `app_auth_devices` | Dispositivos con «Mantener sesión iniciada». Guarda el **hash** del token de cookie (no el token). |
| `app_auth_sessions` | Sesiones activas: `jti`, `user_key`, método (`password`/`passkey`), expiración y tope absoluto, revocación. |
| `app_auth_reauth` | Marcas de reautenticación reciente por sesión (`jti`). |
| `app_auth_prefs` | Preferencias por usuario: `remember` y `lock_mode` (`off`,`reopen`,`1m`,`5m`,`15m`). |
| `app_auth_rate` | Rate limiting de intentos de login (ventana 15 min, 8 intentos por defecto). |
| `app_user_passkeys` | Passkeys del usuario: `credential_id`, `public_key`, `counter`, `transports`, `device_name`, `backup_eligible`, `backup_state`, `created_at`, `last_used_at`, `revoked_at`. |
| `app_webauthn_challenges` | Challenges de WebAuthn: aleatorios, de un solo uso y con expiración (5 min). |

`user_key` unifica ambos orígenes de usuarios: `ventas:<arc_users.usr_idauto>` y
`ops:<app_operarios.id>`. No se modifica ninguna tabla del A2 ni se elimina ningún usuario.

### Frontend (`client/`)

| Archivo | Responsabilidad |
|---|---|
| `src/auth/client.js` | Cliente común: `authFetch` (cookie + JWT corto en memoria), WebAuthn con `@simplewebauthn/browser`, detección de compatibilidad. |
| `src/auth/PasskeyPrompt.jsx` | Ventana «Activa el acceso rápido». |
| `src/auth/AppLock.jsx` | Bloqueo de la aplicación (inactividad / reabrir) con desbloqueo por passkey o contraseña. |
| `src/pages/Perfil.jsx` | Sección **«Mi perfil → Seguridad y acceso»** (reutilizada por almacén y despacho). |
| `src/pages/Login.jsx`, `src/operaciones/OpsLogin.jsx`, `src/despacho/DespLogin.jsx` | Login actualizado: «Acceder con Passkey», «Mantener sesión iniciada», «Recuperar contraseña». |
| Contextos y APIs de cada módulo | Recuperan la sesión por cookie (`GET /api/auth/session`); ya no guardan tokens en `localStorage`. |

## 3. Flujo de sesión

1. **Login por contraseña**: `POST /api/auth/login` → crea una sesión en `app_auth_sessions`
   (registro `jti`) y devuelve un JWT corto (15 min).
   - Con «Mantener sesión iniciada»: además crea un **dispositivo** (token aleatorio en cookie
     `aruca_sid` HttpOnly `SameSite=Lax`, expira en 30 días) y la sesión es persistente.
   - Sin «Mantener…»: cookie de sesión (sin `expires`), expira en 12 h.
2. **Cada petición**: el JWT de acceso (o la cookie) se valida contra `app_auth_sessions`
   (`revocada`, `expires_at`, `absolute_expires_at`). El JWT de acceso dura 15 min; si
   expira, la cookie permite obtener uno nuevo con `GET /api/auth/session`.
3. **Al reabrir** navegador/PWA: `GET /api/auth/session` recupera la sesión desde la cookie,
   sin pedir credenciales.
4. **Logout**: `POST /api/auth/logout` revoca la sesión y el dispositivo y borra la cookie.
5. **Revocación desde servidor**: `DELETE /api/user/sessions/:id`, `POST /api/auth/logout-all`,
   cambio de contraseña (cierra las demás sesiones).

Duraciones configurables por entorno (`SESSION_TTL_DAYS=30`, `SESSION_SHORT_HOURS=12`,
`SESSION_ABSOLUTE_DAYS=60`, `SESSION_TTL_DAYS_BY_ROLE=admin=7,vendedor=30,...`).

### Cookies

- Nombre: `aruca_sid` (`SESSION_COOKIE_NAME`).
- `HttpOnly`, `SameSite=Lax`, `Secure` en HTTPS (o `COOKIE_SECURE=1`), `Path=/`,
  expiración controlada por el servidor.
- No se almacenan contraseñas ni tokens de larga duración en `localStorage`.
  El JWT de acceso (15 min) solo vive en memoria en el cliente.

## 4. Passkeys (WebAuthn)

Biblioteca: **`@simplewebauthn/server`** (backend) y **`@simplewebauthn/browser`** (frontend).

### Vinculación inicial
1. Usuario autenticado (login reciente cuenta como reautenticación).
2. Se comprueba compatibilidad WebAuthn en el navegador.
3. `POST /api/auth/passkeys/register/options` → challenge seguro (un solo uso, 5 min).
4. El dispositivo valida al usuario (huella/Face ID/PIN…).
5. `POST /api/auth/passkeys/register/verify` → verificación criptográfica en el backend y
   guardado de la clave pública. Se permiten **varias passkeys por usuario**.

### Login habitual
- `POST /api/auth/passkeys/login/options` → `POST /api/auth/passkeys/login/verify`.
- Autenticación descubrible (sin usuario) o restringida al usuario indicado.
- Se valida el origen autorizado y el RP ID, la firma, la credencial y su propietario,
  `userVerification` requerida y el contador (protección contra reutilización).
- Los challenges se consumen de forma atómica: un segundo uso falla.

### Reautenticación / desbloqueo con passkey
- `POST /api/auth/passkeys/stepup/options` → `POST /api/auth/passkeys/stepup/verify`.

### Requisitos de producción
- **HTTPS obligatorio** (WebAuthn no funciona sobre HTTP, salvo `localhost`).
- Variables: `WEBAUTHN_RP_ID` (dominio sin esquema), `WEBAUTHN_RP_NAME`,
  `WEBAUTHN_ORIGINS` (orígenes separados por coma).
- Ejemplo producción: `WEBAUTHN_RP_ID=ventas.arucamaquinarias.com`,
  `WEBAUTHN_ORIGINS=https://ventas.arucamaquinarias.com`.
- Staging: `WEBAUTHN_RP_ID=staging.arucamaquinarias.com`,
  `WEBAUTHN_ORIGINS=https://staging.arucamaquinarias.com`.
- Para pruebas locales: `WEBAUTHN_RP_ID=localhost`, `WEBAUTHN_ORIGINS=http://localhost:<puerto>`.

## 5. Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/auth/login` | Login con contraseña (ventas / operaciones / despacho según `modulo`). |
| POST | `/api/auth/logout` | Cierra la sesión actual y revoca dispositivo. |
| GET | `/api/auth/session` | Recupera la sesión (cookie) y devuelve usuario + JWT corto. |
| POST | `/api/auth/reauthenticate` | Step-up con contraseña o passkey. |
| GET | `/api/auth/prefs` · PUT | «Mantener sesión iniciada» y `lock_mode`. |
| POST | `/api/auth/unlock` | Desbloqueo tras inactividad / reabrir. |
| POST | `/api/auth/change-password` | Cambia contraseña (requiere reauth reciente) y cierra otras sesiones. |
| POST | `/api/auth/logout-all` | Cierra todas las sesiones y dispositivos (requiere reauth). |
| POST | `/api/auth/passkeys/register/options` · `/verify` | Registro de passkey (requiere reauth reciente). |
| POST | `/api/auth/passkeys/login/options` · `/verify` | Login con passkey. |
| POST | `/api/auth/passkeys/stepup/options` · `/verify` | Reautenticación/desbloqueo con passkey. |
| GET | `/api/auth/user/passkeys` | Lista passkeys del usuario. |
| PATCH | `/api/auth/user/passkeys/:id` | Renombra una passkey (requiere reauth). |
| DELETE | `/api/auth/user/passkeys/:id` | Revoca una passkey (requiere reauth). |
| GET | `/api/auth/user/sessions` | Sesiones activas. |
| DELETE | `/api/auth/user/sessions/:id` | Revoca una sesión (requiere reauth). |
| POST | `/api/operaciones/auth/login` (compat.) | Login de almacén/despacho; también acepta `modulo`, `persistent`. |

## 6. Base de datos — consultas útiles

```bash
docker exec -it aruca-postgres psql -U aruca -d aruca_a2

# Passkeys registradas
select id, user_key, device_name, backup_eligible, backup_state, created_at, last_used_at, revoked_at
  from app_user_passkeys order by created_at desc;

# Sesiones activas
select jti, user_key, method, persistent, last_seen_at, expires_at, revoked_at
  from app_auth_sessions order by last_seen_at desc;

# Preferencias (mantener sesión / bloqueo)
select * from app_auth_prefs;
```

## 7. Dependencias añadidas

- `server/package.json`: `@simplewebauthn/server@^14.2.1`
- `client/package.json`: `@simplewebauthn/browser@^14.2.0`

## 8. Pruebas realizadas (staging local con Chromium + autenticador virtual WebAuthn)

| Prueba | Resultado |
|---|---|
| Login tradicional (ventas / almacén / despacho) | ✅ |
| Ventana «Activa el acceso rápido» tras primer login | ✅ |
| Registro de passkey (clave pública verificada en backend) | ✅ |
| Login con passkey (virtual authenticator, huella/PIN simulado) | ✅ |
| Persistencia al recargar con cookie HttpOnly y `localStorage` vacío | ✅ |
| Cookie `aruca_sid`: `HttpOnly`, `SameSite=Lax`, `Expires` (30 días) | ✅ |
| «Mantener sesión iniciada» OFF → cookie de sesión (sin expiración) | ✅ |
| Logout revoca sesión y cookie | ✅ |
| Recuperación de sesión solo por cookie (`/api/auth/session`, `/me`) | ✅ |
| Reautenticación obligatoria para operaciones sensibles (sin reauth reciente → 403) | ✅ |
| Reautenticación con contraseña y con passkey (step-up) | ✅ |
| Bloqueo «al volver a abrir» con overlay y desbloqueo | ✅ |
| Preferencias `lock_mode` (validación de valor inválido → 400) | ✅ |
| Sesiones activas listadas; revocación de otra sesión; `logout-all` | ✅ |
| Eliminar passkey desde Mi perfil | ✅ |
| «Mi perfil → Seguridad y acceso» en los tres módulos | ✅ |
| Rate limiting: 9.º intento fallido → 429 | ✅ |
| Restricción por módulo: despacho no entra en operaciones → 403 | ✅ |
| Endpoints de ventas existentes con JWT o cookie (`/api/productos`, `/api/pedidos`) | ✅ |
| Consola de challenges: no se reutiliza un challenge consumido | ✅ |

### Limitaciones de compatibilidad detectadas

- **En esta máquina/staging HTTP**: WebAuthn exige HTTPS (o `localhost`). Las pruebas de
  passkey se hicieron con `WEBAUTHN_RP_ID=localhost` en Chromium con un authenticator virtual.
  Para probar en móviles/Windows/macOS reales hace falta **HTTPS** en `staging.arucamaquinarias.com`
  (ver abajo).
- No se ha probado en dispositivos físicos (Android/iOS/Windows/macOS) ni en PWA instalada;
  las pruebas con autenticador virtual cubren el protocolo WebAuthn completo.
- **PWA**: el service worker no cachea `/api/*`, y la sesión se recupera de la cookie.
  Al cerrar la PWA y reabrir, la cookie persistente mantiene la sesión (probado recargando en
  el mismo perfil de navegador).
- El bloqueo de inactividad en web/PWA depende del navegador (los temporizadores pueden
  pausarse en segundo plano); el backend exige reautenticación reciente para operaciones
  sensibles, así que no es solo un bloqueo visual.
- `e2e.js` preexistente falla al cargar `demo.sql` por `arc_company.emp_idauto` nulo
  (problema previo del script de datos de prueba; no relacionado con este cambio).

## 9. Staging y HTTPS

- nginx configurado: `/etc/nginx/conf.d/staging.arucamaquinarias.com.conf` → proxy a
  `127.0.0.1:3003`.
- Falta el registro DNS `staging.arucamaquinarias.com → 153.79.252.179` (Cloudflare) y
  emitir el certificado:
  `certbot --nginx -d staging.arucamaquinarias.com`.
- Variables de staging ya añadidas en `/srv/aruca/a2-staging/env/.env`:
  `SESSION_*`, `WEBAUTHN_RP_ID=ventas.arucamaquinarias.com`, etc. **Actualizar al publicar
  staging por HTTPS**:
  ```
  WEBAUTHN_RP_ID=staging.arucamaquinarias.com
  WEBAUTHN_ORIGINS=https://staging.arucamaquinarias.com
  CLIENT_ORIGIN=https://staging.arucamaquinarias.com
  ```
