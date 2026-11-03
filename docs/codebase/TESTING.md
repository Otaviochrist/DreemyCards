# Testing

## Core Sections (Required)

### 1) Test Stack and Commands

- Jest 30 with ts-jest; assertions use Jest `expect`.
- Run suites with `npm test`; typecheck source and tests with `npm run typecheck`.
- CI runs Prisma generation, typecheck, lint, format check, and tests in `.github/workflows/ci.yml`.
- Coverage command/threshold: [TODO] no coverage script or configured threshold found.

### 2) Test Layout

Tests live in `tests/*.test.ts` with a shared fixture module. As of 2026-11-03 there are 54 suites / 508 tests covering economy, formation, match simulation, player catalog, RP engine and street flows, competitions (panel, rankings, workflow, penalties), overview rendering, career statistics (`tests/career.test.ts`), authorization/security, and ficha hub choices. These are unit-level tests; no end-to-end Discord or live-database suite is configured.

### 3) Test Scope Matrix

| Scope | Covered? | Targets |
|---|---|---|
| Unit | Yes | Economy, formation, match, player, RP, and security helpers |
| Integration | No configured suite | No live DB/Discord integration suite found |
| E2E | No configured suite | No Discord user-flow runner found |

### 4) Mocking and Isolation Strategy

Rules engines inject `random` functions and test deterministic outcomes. Tests use shared fixtures, local mocks, and `jest.spyOn`; test cases restore spies or clean up env state where needed. CI runs without Discord credentials or a configured live PostgreSQL service.

### 5) Coverage and Quality Signals

Coverage thresholds and a coverage script are not configured (`jest.config.js`, `package.json`). Daily ficha XP adds a database write path; there is no store-level test for that path at present.

### 6) Evidence

- `package.json`, `jest.config.js`, `tsconfig.test.json`
- `tests/fixtures.ts`, `tests/rp-engine.test.ts`, `tests/ficha-hub.test.ts`
- `.github/workflows/ci.yml`
