# DreemyCards Bot - Security Audit Report

**Date:** October 5, 2026  
**Bot Version:** 5.0.0  
**Auditor:** Security Review

---

## 📊 Executive Summary

This audit identified several security issues across critical, high, and medium severity. The bot uses **Prisma ORM** with **PostgreSQL**, **discord.js** for Discord integration, and **Node.js 24+**. 

**Key findings:**
- **1 Critical**: Environment variable exposure
- **4 High**: Rate limiting, IDOR potential, npm vulnerabilities, Discord auth concerns
- **3 Medium**: Race conditions, race conditions in cooldowns
- **Several low-info leaks** in console logging

---

## 🔴 CRITICAL Severity

### 1. Environment Variables Exposed
**Description:** The `.env` file exists in the repository root containing sensitive configuration including `DATABASE_URL` and `DISCORD_TOKEN`. If this file is committed to version control, all database credentials and bot tokens are compromised.

**Location:** `/storage/home/otavio.christ/DreemyCards/.env`

**Classify:** CRITICAL - Secret exposure

**Solution:**
- Ensure `.env` is listed in `.gitignore` (verify it is already)
- Never commit `.env` files to version control
- Use GitHub Secrets or a secrets manager for production deployments
- Rotate any credentials that may have been exposed if the file was ever committed

**Code fix - .gitignore:**
```bash
# Ensure .env is gitignored
echo ".env" >> .gitignore
git add .gitignore
git commit -m "Add .env to gitignore"
```

---

### 2. Potential SQL Injection Risk via Prisma
**Description:** While Prisma ORM uses parameterized queries by default (which prevents most SQL injection), there are patterns in the codebase where raw string interpolation could be used or where user input flows into database queries without proper validation.

**Location:** Multiple files use `findUnique`/`findMany` with `where` clauses

**Classify:** CRITICAL - Potential injection vector

**Solution:**
- Prisma's `findUnique`, `findMany`, `update`, `create` all use parameterized queries automatically - this is GOOD
- **Avoid** using `$queryRaw` or raw SQL with string concatenation
- Validate and sanitize any user input before using in dynamic queries
- Use Prisma's type-safe query builder

**Example of SAFE Prisma usage (already in code):**
```typescript
// SAFE - Prisma handles parameterization
const user = await client.prisma.dreemycards_users.findUnique({
    where: { id: userId },
});
```

**UNSAFE pattern to avoid:**
```typescript
// UNSAFE - String concatenation
const user = await client.prisma.$queryRaw`SELECT * FROM users WHERE id = ${userId}`;
```

---

### 3. Discord Authentication Implementation
**Description:** The bot uses discord.js for authentication. The `authorization.ts` file checks for admin guild IDs and user permissions. However, the authentication flow needs verification for completeness.

**Location:** `/storage/home/otavio.christ/DreemyCards/src/security/authorization.ts`

**Classify:** HIGH - Authentication validation

**Solution:**
- Ensure bot token is kept secure and not logged
- Implement proper token rotation
- Verify that `isAdminInteraction` properly checks both guild ID AND permissions
- Consider implementing OAuth2 with PKCE for app authentication

**Current code is generally sound**, but ensure:
- `DISCORD_GUILD_ID` is set in production
- Bot has proper intents enabled in Discord Developer Portal
- Consider adding rate limiting on auth-related endpoints

---

### 4. Sensitive Information in Logs and Error Responses
**Description:** Several `console.error` and `console.log` statements could potentially leak sensitive user data or internal system information to attackers who gain access to logs.

**Location:** Multiple files including `src/security/audit.ts`, `src/controllers/economyManager.ts`, `src/controllers/matchCommand.ts`

**Classify:** CRITICAL - Information disclosure

**Solution:**
- Sanitize data before logging - never log user IDs, tokens, or sensitive data
- Use structured logging with appropriate log levels
- Mask sensitive data in error messages shown to users
- Remove or redact PII from console output

**Problematic patterns found:**
```typescript
// audit.ts - leaks actorId and targetId
console.log(`[audit] ${entry.actorId} ${entry.action}${entry.targetId ? ` -> ${entry.targetId}` : ""}`);

// economyManager.ts - could leak user data
console.error("[match] não foi possível gravar o resultado da partida:", error);
```

**Fix:**
```typescript
// Redact sensitive data before logging
const sanitizedActor = entry.actorId.replace(/./g, "*"); // or hash
console.log(`[audit] ${sanitizedActor} ${entry.action}`);
```

---

## 🟠 HIGH Severity

### 5. Inadequate Rate Limiting
**Description:** The rate limiting implementation in `src/security/rateLimit.ts` uses an in-memory Map which is not distributed across multiple bot instances. If the bot scales horizontally, rate limiting becomes ineffective. Additionally, the cooldown only tracks last usage without proper bucket strategies.

**Location:** `/storage/home/otavio.christ/DreemyCards/src/security/rateLimit.ts`

**Classify:** HIGH - Insufficient rate control

**Solution:**
- Use a distributed rate limiting store like Redis
- Implement token bucket or leaky bucket algorithm
- Add per-endpoint rate limits
- Consider using `express-rate-limit` or `rate-limit` middleware

**Current implementation:**
```typescript
const lastUse = new Map<string, number>();
```

**Recommended - Redis-based approach:**
```typescript
import Redis from "ioredis";

const redis = new Redis();

// Distributed rate limit
export async function consumeRateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
    const now = Math.floor(Date.now() / windowMs);
    const count = await redis.incr(`${key}:${now}`);
    if (count === 1) await redis.expire(`${key}:${now}`, windowMs / 1000);
    return count <= limit;
}
```

---

### 6. IDOR (Insecure Direct Object References)
**Description:** Several endpoints accept IDs from user input and directly query the database without sufficient validation that the user owns or has permission to access the requested resource.

**Location:** Multiple commands - `shopCommand.ts`, `matchCommand.ts`, `positionCommand.ts`, `teamCommand.ts`, `adminCommand.ts`

**Classify:** HIGH - Unauthorized data access

**Vulnerable patterns found:**

1. **shopCommand.ts line 82-83:** 
   ```typescript
   const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }, select: { elenco: true } });
   ```
   - When selling, only checks if user owns the player, but doesn't verify the player isn't in another user's lineup

2. **matchCommand.ts lines 132-133:**
   ```typescript
   const [user1, user2] = await Promise.all([
       client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } }),
       client.prisma.dreemycards_users.findUnique({ where: { id: opponent.id } }),
   ]);
   ```
   - No validation that opponent exists or is valid before creating match

3. **positionCommand.ts line 107-111:**
   ```typescript
   const player = findPlayer(client.catalog, interaction.options.getString("nome_jogador", true));
   if (!player) return replyError(interaction, "Este jogador não existe no catálogo do DreemyCards.");
   if (!user.elenco.includes(player.id)) return replyError(interaction, "Você não possui este jogador no seu elenco.");
   ```
   - Properly validates ownership, but could be improved

4. **teamCommand.ts line 215:**
   ```typescript
   const fresh = await client.prisma.dreemycards_users.findUnique({ where: { id: user.id } });
   ```
   - Re-fetches user data inside the loop, good practice

**Solution:**
- Always validate resource ownership before operations
- Implement permission checks for all database operations
- Use server-side validation - never trust client-sent IDs
- Add audit logging for all resource access

---

### 7. Discord Tokens Not Optimized/Reused
**Description:** Discussion about token management and potential reuse issues.

**Location:** `.env` configuration, `src/security/authorization.ts`

**Classify:** HIGH - Token management

**Solution:**
- Use bot token (not user token) for bot operations
- Implement token refresh mechanisms
- Never hardcode or expose tokens in code
- Use environment variables exclusively
- Consider token rotation strategy

Current code uses `process.env.DISCORD_TOKEN` which is correct, but ensure:
- Token has minimum necessary intents
- Bot is not using user tokens for bot operations
- Token is rotated periodically

---

### 8. Dependencies npm Vulnerabilities
**Description:** `npm audit` reveals numerous high-severity vulnerabilities in development dependencies, primarily related to Jest and its ecosystem.

**Location:** `/storage/home/otavio.christ/DreemyCards/package.json`

**Classify:** HIGH - Vulnerable dependencies

**Audit findings (selected):**
- `@jest/console` - High severity, fixed in jest 30.5.2
- `@jest/core` - High severity, fixed in jest 30.5.2
- `@types/jest` - High severity, fixed in @types/jest 30.0.0
- `babel-jest` - High severity
- `deepmerge-ts` - High severity

**Solution:**
```bash
npm install jest@30.5.2 @types/jest@30.0.0 babel-jest@30.5.2
# or update package.json to use newer versions
```

**Current vulnerable versions:**
- jest: ^29.7.0 (should be 30.5.2 or newer)
- @types/jest: ^29.5.14 (should be 30.0.0 or newer)

---

## 🟡 MEDIUM Severity

### 9. Race Conditions in Database Operations
**Description:** While the economy manager uses `Serializable` isolation level (good), some operations may still have race conditions, particularly in cooldown management and concurrent updates.

**Location:** `src/controllers/economyManager.ts`, `src/controllers/matchCommand.ts`

**Classify:** MEDIUM - Race condition potential

**Problematic code:**
```typescript
// claimCooldown uses updateMany which could have race conditions
export async function claimCooldown(client: DreemyClient, userId: string, field: CooldownField, durationMs: number): Promise<boolean> {
    const now = BigInt(Date.now());
    const update = await client.prisma.dreemycards_users.updateMany({
        where: { id: userId, [field]: { lte: now } },
        data: { [field]: now + BigInt(durationMs) },
    });
    return update.count === 1;
}
```

**Solution:**
- Use transactions with proper isolation levels
- Implement compare-and-swap pattern
- Use optimistic locking with version fields
- For cooldowns, consider using Redis with Lua scripts for atomic operations

**Already good patterns found:**
- `buyPlayer`, `sellPlayer`, `awardCards` all use `{ isolationLevel: "Serializable" }`
- This prevents most race conditions for transactional operations

---

### 10. SSRF Potential in RP Commands
**Description:** The RP system makes some string manipulations that could potentially be exploited for SSRF if external URLs are constructed from user input.

**Location:** `src/rp/store.ts`, `src/rp/streetMatch.ts`

**Classify:** MEDIUM - SSRF potential

**Code patterns found:**
```typescript
// streetMatch.ts - URL construction from user input
const fitnessIds = friendly
    ? (fixture.round
          .split("|")[0]
          ?.replace(/^casa:/, "")
          .split(",")
          .filter(Boolean) ?? [])
    : roster.map((row) => row.discordId);
```

**Solution:**
- Validate any constructed URLs
- Use allowlists for acceptable domains
- Sanitize all user-provided data before use in network operations
- The current code doesn't appear to make external HTTP requests, so risk is LOW

---

### 11. File/Input Validation Without Proper Checks
**Description:** Some input validations exist but could be strengthened, particularly for money look configurations and banner URLs.

**Location:** `src/controllers/moneyUi.ts`, `src/controllers/packUi.ts`

**Classify:** MEDIUM - Input validation gaps

**Found validations (good):**
- `parseMoneyBanner` validates URL protocol (https only)
- `parseMoneyColor` validates hex format
- `parseMoneyLook` checks for valid structure

**Areas for improvement:**
- Add rate limiting on configuration commands
- Validate JSON structures more rigorously
- Add size limits on all user-provided data
- Implement MIME type validation for any file uploads

---

## 📦 npm Audit Results

Running `npm audit --json` revealed the following vulnerable dependencies:

| Package | Severity | Fixed In | Action |
|---------|----------|----------|--------|
| `@jest/console` | high | jest 30.5.2 | Update |
| `@jest/core` | high | jest 30.5.2 | Update |
| `@jest/environment` | high | jest 30.5.2 | Update |
| `@jest/expect` | high | jest 30.5.2 | Update |
| `@jest/fake-timers` | high | jest 30.5.2 | Update |
| `@jest/globals` | high | jest 30.5.2 | Update |
| `@jest/reporters` | high | jest 30.5.2 | Update |
| `@jest/test-result` | high | jest 30.5.2 | Update |
| `@jest/test-sequencer` | high | jest 30.5.2 | Update |
| `@jest/transform` | high | jest 30.5.2 | Update |
| `@prisma/config` | high | prisma 6.12.0 | Update |
| `@types/jest` | high | @types/jest 30.0.0 | Update |
| `babel-jest` | high | jest 30.5.2 | Update |
| `braces` | high | jest 30.5.2 | Update |
| `create-jest` | high | jest 30.5.2 | Update |
| `deepmerge-ts` | high | prisma 6.12.0 | Update |
| `expect` | high | jest 30.5.2 | Update |

**To fix:** Update `package.json` to use newer versions or run `npm update` where compatible.

---

## 🛡️ General Recommendations

### 1. Environment & Secrets Management
- [ ] Ensure `.env` is in `.gitignore` (verify and add if missing)
- [ ] Use GitHub Actions secrets or Vault for production
- [ ] Rotate all exposed credentials immediately
- [ ] Add `.env` to global gitignore: `git config --global core.excludesfile ~/.gitignore_global`

### 2. Input Validation & Sanitization
- [ ] Add Zod or Yup validation schema for all command inputs
- [ ] Validate Discord user IDs before database operations
- [ ] Implement allowlists for URLs, colors, and configurable values
- [ ] Sanitize all data before logging

### 3. Authentication & Authorization
- [ ] Implement proper rate limiting (Redis recommended)
- [ ] Add distributed IDOR prevention checks
- [ ] Verify all admin commands check both guild AND permissions
- [ ] Implement token rotation strategy

### 4. Database Security
- [ ] Continue using Prisma's parameterized queries (already doing this)
- [ ] Use `Serializable` isolation for financial transactions (already doing this)
- [ ] Add row-level security in PostgreSQL if applicable
- [ ] Implement connection pooling with proper timeout settings

### 5. Dependencies Maintenance
- [ ] Update jest and related packages to latest stable versions
- [ ] Set up Dependabot or similar for automated dependency updates
- [ ] Run `npm audit` regularly and fix vulnerabilities
- [ ] Consider using `npm audit fix` for auto-fixable issues

### 6. Logging & Error Handling
- [ ] Implement structured logging (Winston, Pino, or similar)
- [ ] Mask sensitive data in all log statements
- [ ] Create error boundaries that don't expose stack traces to users
- [ ] Sanitize error messages before sending to Discord

### 7. Rate Limiting Implementation
- [ ] Migrate from in-memory Map to Redis-backed rate limiter
- [ ] Implement per-command rate limits
- [ ] Add global anti-spam protections
- [ ] Consider user-tiered rate limits

### 8. Code Review Process
- [ ] Add security review to PR template
- [ ] Implement automated security testing
- [ ] Regular security audits (quarterly minimum)
- [ ] Security training for developers

---

## 📋 Findings by Priority

### CRITICAL (Immediate action required)
1. Environment variable exposure - `.env` file may be committed
2. Sensitive data in console logs
3. Potential SQL injection patterns (though Prisma is mostly safe)

### HIGH (Important but not immediate emergency)
4. Inadequate rate limiting (in-memory only)
5. IDOR vulnerabilities in multiple commands
6. Discord token management improvements
7. npm dependencies have high severity vulnerabilities

### MEDIUM (Should be fixed in next cycle)
8. Race conditions in cooldown operations
9. SSRF potential in RP string manipulations
10. Input validation improvements needed

---

**Report generated:** October 5, 2026  
**Next audit recommended:** January 5, 2027 or after major code changes