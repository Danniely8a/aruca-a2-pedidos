# syntax=docker/dockerfile:1.7

# ---------- 1) Build del cliente (Vite -> dist) ----------
FROM node:22-alpine AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY client/ ./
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
