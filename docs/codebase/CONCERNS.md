# Concerns

## Core Sections (Required)

### 1) Top Risks (Prioritized)

| Severity | Concern | Evidence | Impact / action |
|---|---|---|---|
| High | Schema changes are pushed directly, without migrations; deployed DB may lag code | `package.json`, `prisma/schema.prisma` | Run `npm run prisma:push` against the target DB before publishing code that uses new tables or columns. Missing tables cause P2021 and missing columns cause P2022. |
| Medium | `.env.example` does not list supported `REDIS_URL` and refers to `/reloadplayers` | `.env.example`, `src/security/env.ts`, `src/commands/` | Refresh template/comment text. |
| Low | Cooldown comment still says memory-only although interaction routing uses Redis wrapper | `src/config/economy.ts`, `src/events/interactionCreate.ts` | Update the stale comment when touching the cooldown config. |
| Medium | Rate limits fall back to process-local memory if Redis is absent or unavailable | `src/security/rateLimit.redis.ts` | Limits do not coordinate across instances and reset on restart. |
| Medium | Discord role delivery can be blocked by permissions or hierarchy | `src/rp/playerRoles.ts`, `src/rp/nationality.ts` | Check Manage Roles and the role order. The player-role queue retries pending deliveries. Nationality delivery is tracked separately. |
| Medium | Timers for street-match reactions are in memory | `src/rp/streetPlay.ts` | Restart loses scheduled callbacks; overdue actions are settled on later interaction. |

### 2) Technical Debt

| Debt item | Where | Risk / suggested fix |
|---|---|---|
| Environment template omits optional Redis and contains stale command references | `.env.example` | Align the template with `src/security/env.ts` and current commands. |
| No migration history; schema uses `db push` | `prisma/schema.prisma`, `package.json` | Keep schema/database rollout order explicit. |

### 3) Security Concerns

No concrete unmitigated vulnerability was established in this documentation pass. Admin guild/permission checks, blacklist gates, and mention restrictions are present; review these boundaries when touching those flows (`src/security/authorization.ts`, `src/index.ts`).

### 4) Performance and Scaling Concerns

| Concern | Evidence | Scaling risk | Action |
|---|---|---|---|
| Redis fallback is per-process | `src/security/rateLimit.redis.ts` | Multiple instances do not share limits | Provision Redis if shared limits are required. |
| Street-match timers are in memory | `src/rp/streetPlay.ts` | Restart loses timer callbacks | Preserve overdue settlement or persist timers if recovery requirements change. |

### 5) Fragile/High-Churn Areas

90-day history leaders: `src/commands/economy/matchCommand.ts` (13 changes), `src/commands/rp/partidaCommand.ts` (10), `src/rp/sheetUi.ts` (9), `src/controllers/helpUi.ts` and `src/events/interactionCreate.ts` (8 each). Make narrow changes and inspect adjacent routing/state logic.

### 6) `[ASK USER]` Questions

None blocking this codebase map. Optional Redis is supported in code; production provisioning remains deployment-specific.

### 7) Evidence

- `src/commands/economy/matchCommand.ts`, `src/commands/rp/partidaCommand.ts`, `src/rp/sheetUi.ts`, `src/events/interactionCreate.ts`
- `src/security/authorization.ts`, `src/security/rateLimit.redis.ts`, `src/rp/streetPlay.ts`, `.github/workflows/ci.yml`
- `.env.example`, `src/security/env.ts`, `prisma/schema.prisma`
