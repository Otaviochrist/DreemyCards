# Structure

## Core Sections (Required)

### 1) Top-Level Map

| Path | Purpose |
|---|---|
| `src/commands/` | Slash commands grouped by admin, economy, RP, and utilities |
| `src/controllers/` | Command base, economy services, admin and UI flows |
| `src/rp/` | Football roleplay state, engines, persistence, career UI, nationality delivery and queued player-role synchronization |
| `src/competitions/` | Competitions: service, schedule, standings, live, settlement, player panel, rankings, career |
| `src/config/` | Economy, RP, Série A and configured Discord role IDs |
| `src/security/` | Environment validation, authorization, audit, and rate limits |
| `src/ui/` | Canvas rendering (table, round poster, overview, lineup) and shared embeds/theme |
| `prisma/` | PostgreSQL schema |
| `scripts/`, `tests/` | Seed/helper scripts and Jest suites |
| `assets/`, `brand/` | Runtime images/fonts and brand concepts |
| `docs/` | Project documentation |

### 2) Entry Points

- Runtime: `src/index.ts` → compiled `dist/index.js`, selected by `package.json`.
- Command registration: `src/deploy-commands.ts` (`npm run deploy`).
- CI: `.github/workflows/ci.yml`.

### 3) Module Boundaries

| Boundary | Owns | Keep elsewhere |
|---|---|---|
| `src/commands/` | Discord command definitions and interaction orchestration | Pure game rules and DB schema |
| `src/controllers/`, `src/rp/` | Economy services, RP rules/state, reusable UI flow | Command discovery |
| `src/config/` | Game/economy constants and club catalog | Runtime request state |
| `prisma/` | Persistent database schema | Runtime-generated client code |

### 4) Naming and Organization Rules

Commands live in `src/commands/<group>/<name>Command.ts`; events are classes in `src/events/`. Imports are relative; there are no TypeScript path aliases. Files and directories prefixed `_` are skipped by the runtime loaders.

### 5) Evidence

- `src/index.ts`, `src/client.ts`, `src/deploy-commands.ts`
- `src/commands/`, `src/controllers/`, `src/rp/`
- `tsconfig.json`, `.github/workflows/ci.yml`
