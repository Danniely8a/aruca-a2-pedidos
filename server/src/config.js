import 'dotenv/config';

const int = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const jwtSecret = process.env.JWT_SECRET || 'dev-secret-change-me';

export const config = {
  port: int(process.env.PORT, 4000),
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  // Sesión separada para el personal de almacén. Nunca comparte el token de ventas.
  opsJwtSecret: process.env.OPS_JWT_SECRET || `${jwtSecret}:operaciones`,
  opsJwtExpiresIn: process.env.OPS_JWT_EXPIRES_IN || '12h',
  opsAdminNombre: process.env.OPS_ADMIN_NOMBRE || 'Jefe de Almacén',
  opsAdminEmail: process.env.OPS_ADMIN_EMAIL || 'humberto@aruca.com',
  opsAdminPassword: process.env.OPS_ADMIN_PASSWORD || '123456',
  // ---- Sesión persistente y Passkeys (WebAuthn) ----
  sessionCookieName: process.env.SESSION_COOKIE_NAME || 'aruca_sid',
  sessionTtlDays: int(process.env.SESSION_TTL_DAYS, 30),
  sessionShortHours: int(process.env.SESSION_SHORT_HOURS, 12),
  sessionAbsoluteDays: int(process.env.SESSION_ABSOLUTE_DAYS, 60),
  // Ajuste por rol: "admin=7,vendedor=30,jefe=30,despacho=30,operario=30"
  sessionTtlByRole: (() => {
    const out = {};
    for (const par of (process.env.SESSION_TTL_DAYS_BY_ROLE || '').split(',')) {
      const [rol, dias] = par.split('=').map((s) => s && s.trim());
      const n = Number(dias);
      if (rol && Number.isFinite(n) && n > 0) out[rol] = Math.trunc(n);
    }
    return out;
  })(),
  cookieSecure: process.env.COOKIE_SECURE === '1',
  reauthValidMinutes: int(process.env.REAUTH_VALID_MINUTES, 10),
  loginMaxAttempts: int(process.env.LOGIN_MAX_ATTEMPTS, 8),
  // Relying Party de WebAuthn.
  // WEBAUTHN_RP_ID debe ser el dominio (sin esquema). WEBAUTHN_ORIGINS admite
  // varios orígenes separados por coma (p. ej. https://ventas... y http://localhost:5173).
  webauthnRpId: (process.env.WEBAUTHN_RP_ID || '').trim(),
  webauthnRpName: process.env.WEBAUTHN_RP_NAME || 'Aruca A2 Pedidos',
  webauthnOrigins: (process.env.WEBAUTHN_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // Impuesto: acepta 0.16 (fracción) o 16 (porcentaje) → se normaliza a fracción
  taxRate: (() => {
    const v = int(process.env.TAX_RATE, 0.16);
    return v > 1 ? v / 100 : v;
  })(),
  currency: process.env.CURRENCY || '$',
  // Zona horaria usada para agrupar los reportes por día/semana/mes
  reportTimezone: process.env.REPORT_TIMEZONE || 'America/Caracas',
  // Máximo de líneas (productos) por documento: aplica a pedidos y presupuestos.
  maxItemsPorDocumento: Math.max(1, int(process.env.MAX_ITEMS_DOCUMENTO, 15)),
  // Valores por defecto del mapeo A2 para pedidos creados desde la web
  depositSource: int(process.env.A2_DEPOSITO, 1),
  currencyCode: int(process.env.A2_MONEDA, 2),
  paymentCurrency: int(process.env.A2_MONEDA_PAGO, 2),
  serie: process.env.A2_SERIE || 'WEB',
  machine: process.env.A2_MAQUINA || 'WEB',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  // Tipo de operación A2 que identifica los pedidos montados desde la web
  // (10 = "Pedidos" en arc_tipo_operacion; 1 es "Traslados")
  orderTipo: int(process.env.A2_TIPO_PEDIDO, 10),
  // Módulo de correlativos en arc_correlatives (si no existe, se genera solo)
  orderModule: process.env.A2_MODULO_PEDIDO || 'Pedidos',
  // Lista de precios a usar (1..6) y si el precio ya trae impuestos
  priceLevel: Math.min(6, Math.max(1, int(process.env.A2_LISTA_PRECIO, 1))),
  priceWithTax: process.env.A2_PRECIO_CON_IMPUESTO === '1'
};
