# Aruca A2 Pedidos — despliegue

App **React (Vite) + Express** en un único contenedor. La API sirve también el frontend compilado.

| Entorno | Puerto | Contenedor | Rama |
| --- | --- | --- | --- |
| Producción | `3002` | `aruca-a2-prod` | `main` |
| Staging | `3003` | `aruca-a2-staging` | `staging` |

## Base de datos

Postgres local en el contenedor `aruca-postgres`, **base `aruca_a2`** (separada de la de aruca-web):

- 23 tablas del A2 (`arc_*`) + tablas de la plataforma (`app_*`).
- Datos replicados: 720.885 existencias, 5.582 clientes, 4.810 inventario, 4.923 precios, etc.
- Triggers de ArucaSync aplicados (`server/sql/triggers.sql`).

## Variables

- Prod: `/srv/aruca/a2-prod/env/.env`
- Staging: `/srv/aruca/a2-staging/env/.env`

## Comandos

```bash
cd /srv/aruca/a2-prod && docker compose --env-file env/.env up -d --build
cd /srv/aruca/a2-staging && docker compose --env-file env/.env up -d --build
```

## Ver la base de datos

```bash
docker exec -it aruca-postgres psql -U aruca -d aruca_a2
docker exec -it aruca-postgres psql -U aruca -d aruca_a2 -c "\dt"
```
