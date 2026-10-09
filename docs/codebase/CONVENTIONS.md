# Conventions

## Core Sections (Required)

### 1) Naming Rules

| Item | Rule | Example |
|---|---|---|
| Command files | PascalCase with `Command` suffix | `fichaCommand.ts` |
| Events/controllers | camelCase descriptive names | `interactionCreate.ts`, `matchController.ts` |
| Types/classes | PascalCase | `DreemyClient`, `MatchState` |
| Constants | UPPER_SNAKE_CASE | `XP_PER_ROLL_UPGRADE` |
| Env vars | UPPER_SNAKE_CASE | `DATABASE_URL` |

### 2) Formatting and Linting

Prettier uses four spaces, 140 columns, double quotes, and trailing commas (`.prettierrc.json`). ESLint uses flat config (`eslint.config.mjs`). TypeScript is strict, target ES2023 and CommonJS. Imports are relative, with no aliases. Avoid broad formatting of `assets/` and `prisma/` when correcting line-ending-only diffs; see `AGENTS.md` for the Windows CRLF caveat.

### 3) Import and Module Conventions

Imports are relative; no path aliases or barrel-export convention is configured. Loaders discover command/event modules by directory scan and skip underscore-prefixed names.

### 4) Error and Logging Conventions

User-facing text is pt-BR. Use `replyError`, `replySuccess`, or `replySceneError` from `src/ui/theme.ts` for command responses. Errors in component collectors are handled centrally in `src/controllers/collectorController.ts`; logs use `console` and should not expose secrets or raw sensitive data.

### 5) Testing Conventions

Jest tests are `tests/*.test.ts`, run through ts-jest. Prefer pure functions and injected random sources; coverage thresholds are not configured in `jest.config.js`.

### 6) Evidence

- `.prettierrc.json`, `eslint.config.mjs`, `tsconfig.json`, `jest.config.js`
- `src/controllers/commandStructure.ts`, `src/ui/theme.ts`
- `tests/rp-engine.test.ts`, `tests/matchController.test.ts`
