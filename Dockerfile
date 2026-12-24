# syntax=docker/dockerfile:1.7

# ---------- 1) Build del cliente (Vite -> dist) ----------
FROM node:22-alpine AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY client/ ./
# Configuración pública de Firebase para las notificaciones push (Vite las
# incrusta en build). Si no se pasan, la app funciona sin push.
ARG VITE_FIREBASE_API_KEY=""
ARG VITE_FIREBASE_AUTH_DOMAIN=""
ARG VITE_FIREBASE_PROJECT_ID=""
ARG VITE_FIREBASE_STORAGE_BUCKET=""
ARG VITE_FIREBASE_MESSAGING_SENDER_ID=""
ARG VITE_FIREBASE_APP_ID=""
ARG VITE_FIREBASE_VAPID_KEY=""
ENV VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY \
    VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN \
    VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID \
    VITE_FIREBASE_STORAGE_BUCKET=$VITE_FIREBASE_STORAGE_BUCKET \
    VITE_FIREBASE_MESSAGING_SENDER_ID=$VITE_FIREBASE_MESSAGING_SENDER_ID \
    VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID \
    VITE_FIREBASE_VAPID_KEY=$VITE_FIREBASE_VAPID_KEY
RUN npm run build

# ---------- 2) Dependencias del servidor ----------
FROM node:22-alpine AS server-deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json* ./
RUN npm ci --omit=dev --no-audit --no-fund

# ---------- 3) Runtime ----------
FROM node:22-alpine AS runner
ENV NODE_ENV=production
RUN apk add --no-cache tzdata && addgroup -g 1001 -S nodejs && adduser -u 1001 -S app -G nodejs
WORKDIR /app

COPY --from=server-deps --chown=app:nodejs /app/server/node_modules ./server/node_modules
COPY --chown=app:nodejs server/ ./server/
COPY --from=client --chown=app:nodejs /app/client/dist ./client/dist

USER app
WORKDIR /app/server
EXPOSE 4000
ENV PORT=4000 TZ=America/Caracas
CMD ["node", "src/index.js"]
