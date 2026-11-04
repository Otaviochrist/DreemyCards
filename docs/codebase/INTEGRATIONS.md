# Integrations

## Core Sections (Required)

### 1) Integration Inventory

| System | Purpose | Auth/config | Evidence |
|---|---|---|---|
| Discord API | Bot gateway, slash-command registration, messages/components | `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` | `src/index.ts`, `src/deploy-commands.ts` |
| PostgreSQL | Economy, catalog, RP and audit persistence | `DATABASE_URL` via Prisma | `prisma/schema.prisma`, `src/controllers/databaseProvider.ts` |
| Redis (optional) | Shared rate-limit windows | `REDIS_URL` | `src/security/rateLimit.redis.ts`, `src/security/env.ts` |
| Remote image URLs | Player/card and custom banner rendering | URL validation/loading in UI modules | `src/ui/canvas.ts`, `src/rp/sheetLook.ts` |

### 2) Data Stores

Prisma/PostgreSQL stores economy, player catalog, RP, and audit records. Optional Redis stores shared rate-limit windows. `client.catalog` is an in-memory snapshot populated from the database at startup.

### 3) Secrets and Credentials Handling

Prisma Client is a process singleton. The catalog is loaded from PostgreSQL into `client.catalog` at startup and can be reloaded from `/admin`. Credentials are read from environment variables; no credentials should be committed. `.env.example` currently omits optional `REDIS_URL` and has stale `/reloadplayers` comments.

### 4) Reliability and Failure Behavior

Financial transactions retry selected Prisma conflicts in `src/economy/wallet.ts`. Redis errors fall back to process-local rate limits. Discord role delivery retries via `dreemyrp_role_sync`. Nationality capacity uses a paginated REST member lookup and requires Server Members Intent in the Developer Portal. The client still connects with the `Guilds` Gateway intent only.

### 5) Observability for Integrations

Logs use `console`; process-level unhandled rejection and exception handlers are in `src/index.ts`. No metrics or tracing setup was found in repository configuration.

### 6) Evidence

- `.env.example`, `src/security/env.ts`, `src/index.ts`
- `src/controllers/databaseProvider.ts`, `src/security/rateLimit.redis.ts`
- `src/ui/canvas.ts`, `src/rp/sheetLook.ts`, `src/deploy-commands.ts`
