# Stack

## Core Sections (Required)

### 1) Runtime Summary

| Area | Current value | Evidence |
|---|---|---|
| Language | TypeScript 5.9, strict | `package.json`, `tsconfig.json` |
| Runtime | Node.js 24+ | `.nvmrc`, `package.json` |
| Package manager | npm with lockfile | `package-lock.json` |
| Module/build | CommonJS; `tsc` to `dist/` | `tsconfig.json`, `package.json` |

### 2) Production Frameworks and Dependencies

| Dependency | Role | Evidence |
|---|---|---|
| `discord.js` 14 | Discord gateway, slash commands, components | `package.json`, `src/index.ts` |
| Prisma 6 / `@prisma/client` | PostgreSQL access | `package.json`, `prisma/schema.prisma` |
| `@napi-rs/canvas` | Pack, field, and lineup images | `package.json`, `src/ui/` |
| `ioredis` 6 | Optional shared rate limit store | `package.json`, `src/security/rateLimit.redis.ts` |
| `dotenv` | Load local environment | `package.json`, `src/index.ts` |

### 3) Development Toolchain

TypeScript, tsx, Jest 30, ts-jest, ESLint 9, and Prettier 3 (`package.json`).

### 4) Key Commands

```bash
npm ci
npm run build
npm run typecheck
npm run lint
npm run format:check
npm test
npm run prisma:push
```

`prisma:push` applies the schema directly; the project has no migration files.

### 5) Environment and Config

`DATABASE_URL` and `DISCORD_TOKEN` (or `MAIN_TOKEN`) are required at runtime. `DISCORD_CLIENT_ID` is required to deploy commands. `REDIS_URL`, guild IDs, and emoji overrides are optional. `REDIS_URL` is validated in `src/security/env.ts`, but is missing from `.env.example`.

### 6) Evidence

- `package.json`, `package-lock.json`, `.nvmrc`, `tsconfig.json`
- `.env.example`, `src/security/env.ts`
- `prisma/schema.prisma`, `.github/workflows/ci.yml`, `squarecloud.app`
