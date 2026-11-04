# Architecture

## Core Sections (Required)

### 1) Architectural Style

Primary style: single-process, event-driven Discord bot with modules for card economy and football RP. Startup order is explicit: Prisma connection → client → catalog load → event/command discovery → login (`src/index.ts`).

### 2) System Flow

```text
Discord interaction → interactionCreate → command/component handler
  → controller or RP/economy rules → Prisma/PostgreSQL (optional Redis)
  → Discord reply/embed/component
```

1. `src/index.ts` validates env and connects Prisma.
2. `DreemyClient` loads the catalog and discovers event/command modules.
3. `interactionCreate` routes slash commands, autocomplete, and components.
4. Command modules call controllers or RP services.
5. Services persist through Prisma and reply through Discord interactions.

### 3) Layer/Module Responsibilities

| Module | Owns | Does not own | Evidence |
|---|---|---|---|
| `commands/` | Discord command definitions and interaction entry logic | Shared pure game rules | `src/commands/` |
| `controllers/` | Economy transactions, admin flows, image payloads, collectors | RP game-state model | `src/controllers/` |
| `rp/` | Pure game rules, live state, sheet data access, RP UI | Slash-command discovery | `src/rp/` |
| `security/` | Access checks, audit, environment validation, rate limiting | Command-specific UI | `src/security/` |
| `prisma/` | Persistent relational schema | Runtime query orchestration | `prisma/schema.prisma` |

### 4) Reused Patterns

- Pure RP/economy calculations accept injectable randomness for deterministic tests (`src/rp/engine.ts`, `src/controllers/matchController.ts`).
- Economy buy/sell uses serializable transactions (`src/controllers/economyManager.ts`).
- Street-match timers and fallback rate-limit state are process-local; a restart loses those timers/state markers (`src/rp/streetPlay.ts`, `src/security/rateLimit.redis.ts`).
- Schema changes use `prisma db push`; deploying code before syncing the DB can produce P2022 for a missing column or P2021 for a missing table such as `dreemyrp_role_sync`.

- Player role sync stores versioned jobs with the state-changing transaction and updates Discord after commit. The ready worker retries due jobs. Nationality delivery separately reserves capacity before granting a role.

### 5) Known Architectural Risks

- Street-match reaction timers are process-local and lost on restart.
- Redis is optional; rate limiting falls back to process-local memory when Redis is unavailable.
- Schema changes use direct pushes without migration history, so code/database rollout order matters.

### 6) Evidence

- `src/index.ts`, `src/client.ts`, `src/events/interactionCreate.ts`
- `src/controllers/economyManager.ts`, `src/rp/engine.ts`, `src/rp/store.ts`
- `src/security/rateLimit.redis.ts`, `prisma/schema.prisma`
