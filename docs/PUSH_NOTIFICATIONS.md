# Notificaciones push — A2 Pedidos

Sistema de notificaciones con **campana** (en los tres módulos) y **push web**
(Firebase Cloud Messaging) para ventas, almacén y despacho.

Firebase se usa **solo** para distribuir el push. La base de datos sigue siendo
PostgreSQL (tablas propias `app_notifications`, `app_push_devices`, `app_push_prefs`).

## 1. Qué hace

- **Campana** en la cabecera de Ventas, Almacén y Despacho: contador de no leídas,
  lista ordenada por fecha, icono por tipo, leídas/no leídas, "marcar todas como
  leídas" y acceso directo al pedido.
- **Push** a los dispositivos donde el usuario activó las notificaciones
  (varios dispositivos por usuario; PWA y navegador; Android, iOS (PWA), escritorio).
- **Configuración** en *Mi perfil → Seguridad y acceso → Notificaciones push*:
  activar/desactivar en este dispositivo y **enviar notificación de prueba**.
  El permiso del navegador solo se pide tras pulsar el botón.
- Al **cerrar sesión** se desvinculan los dispositivos y tokens del usuario.

## 2. Eventos (automáticos, tras confirmar el cambio)

| Evento | Cuándo | Destinatarios |
|---|---|---|
| `nuevo_pedido` | Al crear un pedido o presupuesto | Almacén (jefes y operarios) |
| `pedido_preparado` | Al validar el pedido en almacén (jefe) | Despacho (despachadores) |
| `pedido_despachado` | Al recibir el pedido en despacho (sale a ruta) | Vendedor responsable (`arc_transacciones.trn_user`) |
| `pedido_entregado` | Al registrar la entrega en despacho | Vendedor responsable |
| `incidencia` | Al marcar un faltante en un ítem | Jefes de almacén + operario asignado |
| `pedido_anulado` | Al marcar el documento como anulado/eliminado (admin) | Jefes, operario asignado y despachador |

- Las notificaciones se crean **después** de confirmar la operación.
- No se duplican: `app_notifications.dedupe_key` es único por usuario (ej.
  `nuevo:<pedido>`, `preparado:<pedido>`).
- Un fallo de Firebase **nunca** impide crear/actualizar el pedido (todo va con
  `catch` y se registra en el log).

## 3. Configuración de Firebase (una sola vez)

1. En https://console.firebase.google.com crear (o reutilizar) el proyecto.
2. **Agregar app Web** → copiar `apiKey`, `authDomain`, `projectId`,
   `storageBucket`, `messagingSenderId`, `appId`.
3. **Configuración del proyecto → Cloud Messaging** → activar *Cloud Messaging API (Legacy)*
   si se pide, y en *Web Push certificates* generar un par de claves → copiar la
   **clave pública (VAPID)** (`VITE_FIREBASE_VAPID_KEY`).
4. **Cuentas de servicio → Generar nueva clave privada** (JSON). Ese JSON va **solo**
   en el backend (`FIREBASE_SERVICE_ACCOUNT`), nunca en el frontend ni en el repo.

### Variables de entorno — backend (solo servidor)

En `/srv/aruca/a2-staging/env/.env` y `/srv/aruca/a2-prod/env/.env`:

```bash
# Opción A: JSON completo en una línea
FIREBASE_SERVICE_ACCOUNT={"type":"service_account","project_id":"...","client_email":"...","private_key":"-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n", ...}
# Opción B: ruta a un archivo JSON (recomendado; montar solo en el contenedor)
FIREBASE_SERVICE_ACCOUNT_FILE=/run/secrets/firebase-service-account.json
# Opción C: por partes
FIREBASE_PROJECT_ID=...
FIREBASE_CLIENT_EMAIL=...
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

Si no hay credenciales, el backend arranca igual y **solo** la campana funciona
(`push_server: false` en `/api/notifications/push/prefs`).

> Las credenciales del Admin SDK no deben exponerse. El endpoint de prefs solo
> devuelve un booleano `push_server`, nunca el contenido de la credencial.

### Variables de entorno — frontend (build, públicas)

Se incrustan en build (Vite). En `/srv/aruca/a2-staging/env/.env` y prod:

```bash
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=proyecto.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=proyecto
VITE_FIREBASE_STORAGE_BUCKET=proyecto.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789
VITE_FIREBASE_APP_ID=1:123456789:web:...
VITE_FIREBASE_VAPID_KEY=...
```

El `docker-compose.yml` pasa estas variables como `args` al `Dockerfile` (etapa
del cliente). En Vercel, definirlas en *Project → Settings → Environment Variables*.

En el navegador la configuración pública se entrega al service worker
`/firebase-messaging-sw.js?config=<base64>` al registrarse; no hay credenciales privadas.

## 4. Activación por parte del usuario

1. Entrar a **Mi perfil → Seguridad y acceso → Notificaciones push**.
2. Pulsar **Activar notificaciones** → el navegador pide permiso → se registra el
   token FCM y el dispositivo en `app_push_devices`.
3. Pulsar **Enviar notificación de prueba** para comprobar campana + push.
4. En móvil, para recibir en segundo plano, instalar la PWA (Android: Chrome →
   *Instalar aplicación*; iOS: Safari → *Compartir → Añadir a pantalla de inicio*).
   En iOS el Web Push solo funciona con la PWA instalada (iOS 16.4+).

Repetible en varios dispositivos del mismo usuario; cada uno se registra aparte.

## 5. Endpoints (requieren sesión de cualquier módulo)

| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/notifications` | Lista (40 últimas) + `unread` |
| GET | `/api/notifications/unread-count` | Contador |
| POST | `/api/notifications/:id/read` | Marcar una leída |
| POST | `/api/notifications/read-all` | Marcar todas leídas |
| POST | `/api/notifications/devices` | Registrar token FCM `{ registration_id, device_type, platform }` |
| DELETE | `/api/notifications/devices/:registrationId` | Dar de baja un dispositivo |
| GET/PUT | `/api/notifications/push/prefs` | Estado del push por usuario (`enabled`, `devices`, `push_server`) |
| POST | `/api/notifications/push/test` | Enviar prueba (campana + push) |

## 6. Base de datos (migraciones idempotentes, no destructivas)

Se crean solas al arrancar (`server/src/notificationSchema.js`):

- **`app_notifications`**: `id`, `user_key`, `event_type`, `title`, `message`,
  `reference_id`, `reference_type`, `link`, `dedupe_key`, `read_at`, `push_sent_at`, `created_at`.
- **`app_push_devices`**: `id`, `user_key`, `registration_id` (único), `device_type`,
  `platform`, `user_agent`, `active`, `last_seen_at`, `created_at`, `updated_at`.
- **`app_push_prefs`**: `user_key`, `enabled`, `updated_at`.

`user_key` = `ventas:<arc_users.usr_idauto>` | `ops:<app_operarios.id>` (misma
convención que sesiones/passkeys). Los tokens inválidos/revocados que devuelve FCM
se marcan `active=false` automáticamente.

## 7. Seguridad

- Todos los endpoints exigen sesión válida (ventas o operaciones/despacho) y cada
  usuario solo ve/suprime sus notificaciones.
- Destinatarios calculados en el servidor según rol y pedido (`trn_user`,
  `app_operaciones_pedidos.operario_id`, `app_despachos.despachador_id`).
- El acceso directo solo navega a la ruta del pedido; los permisos se validan en
  los endpoints existentes al abrir el pedido.
- Las notificaciones no incluyen importes ni datos comerciales sensibles.
- Credenciales del Admin SDK solo en variables de entorno del backend.
- HTTPS obligatorio (ya en producción) para Web Push.

## 8. Archivos

**Backend (`server/src/`)**
- `notificationSchema.js` (nuevo) — tablas.
- `notifications/fcm.js` (nuevo) — Firebase Admin (lazy, opcional), envío y limpieza de tokens.
- `notifications/service.js` (nuevo) — eventos, dedupe, campana, dispositivos, prefs, prueba.
- `routes/notifications.js` (nuevo) — endpoints `/api/notifications/*`.
- `app.js` — monta `/api/notifications` (antes de los routers `/api` genéricos).
- `db.js` — crea el esquema de notificaciones.
- `routes/orders.js` — hooks: nuevo documento, anulado.
- `routes/operations.js` — hooks: preparado (validar jefe), incidencia (faltante).
- `routes/despacho.js` — hooks: despachado (recibir), entregado.
- `routes/auth.js` — logout/logout-all desvinculan dispositivos push.

**Frontend (`client/src/`)**
- `notifications/push.js` (nuevo) — FCM: permiso, token, registro, sync, prueba.
- `notifications/NotificationContext.jsx` (nuevo) — campana: carga, contador, sondeo, leídas.
- `notifications/NotificationBell.jsx` (nuevo) — campana y panel.
- `notifications/NotifIcons.jsx` (nuevo) — iconos SVG por tipo.
- `notifications/PushSettings.jsx` (nuevo) — configuración en perfil.
- `components/Layout.jsx`, `operaciones/OpsLayout.jsx`, `despacho/DespLayout.jsx` — campana.
- `pages/Perfil.jsx` — sección push.
- `main.jsx` — `NotificationProvider`.
- `despacho/DespHome.jsx` — abre el detalle con `?pedido=ID`.
- `styles.css` — estilos de campana, push y ajuste del topbar en móvil.

**Otros**
- `client/public/firebase-messaging-sw.js` (nuevo) — SW de FCM (segundo plano + clic).
- `Dockerfile`, `docker-compose.yml` (staging y prod) — args `VITE_FIREBASE_*`.
- `server/package.json` — `firebase-admin`; `client/package.json` — `firebase`.

## 9. Pruebas realizadas (staging, sin credenciales Firebase reales)

- Campana: listar, contador, marcar una, marcar todas.
- Eventos: nuevo pedido → almacén; validar → despacho; recibir → vendedor;
  entregar → vendedor; faltante → jefe + operario; anulado → jefes + operario + despachador.
- Deduplicación: re-marcar faltante no duplica.
- Visibilidad por rol: cada usuario solo ve sus notificaciones.
- Dispositivos: registro de token, `enabled`, prueba (campana; `push_server=false` sin Firebase).
- UI: campana en los tres módulos (móvil 390px), sección push en Perfil,
  sin scroll horizontal.
- Cierre de sesión: desvincula dispositivos.

Pendiente de validar con credenciales reales de Firebase: recepción push en
Android PWA, escritorio y iOS PWA, en primer plano y en segundo plano.
