import type DreemyClient from "../src/client";
import { validateTeam } from "../src/components/registerComponents";
import { adminGuildIds, isConfiguredAdminGuild, isDiscordSnowflake } from "../src/security/authorization";
import { audit } from "../src/security/audit";
import { validateRuntimeEnvironment } from "../src/security/env";
import { checkRateLimit, resetRateLimit } from "../src/security/rateLimit.redis";
import { resetCooldown } from "../src/security/rateLimit";

describe("validateTeam", () => {
    it("accepts and normalizes a valid team", () => {
        expect(validateTeam(" fla ", "  Flamengo   RJ ")).toEqual({ sigla: "FLA", timeName: "Flamengo RJ" });
        expect(validateTeam("SAO1", "São Paulo")).toEqual({ sigla: "SAO1", timeName: "São Paulo" });
    });

    it.each([
        ["@E", "Time Bom"],
        ["AB", "Time Bom"],
        ["ABC", "@everyone"],
        ["ABC", "<@&123456>"],
        ["ABC", "**negrito**"],
        ["ABC", "abc"],
    ])("rejects sigla %p / nome %p", (sigla, nome) => {
        expect("error" in validateTeam(sigla, nome)).toBe(true);
    });
});

describe("admin guilds", () => {
    const env = { ...process.env };
    afterEach(() => {
        process.env = { ...env };
    });

    it("combines DISCORD_GUILD_ID and ADMIN_GUILD_IDS", () => {
        process.env.DISCORD_GUILD_ID = "1234567890";
        process.env.ADMIN_GUILD_IDS = "2234567890, 3234567890,";
        expect([...adminGuildIds()]).toEqual(["1234567890", "2234567890", "3234567890"]);
        expect(isConfiguredAdminGuild("3234567890")).toBe(true);
        expect(isConfiguredAdminGuild("4234567890")).toBe(false);
        expect(isConfiguredAdminGuild(null)).toBe(false);
    });

    it("denies everything when nothing is configured", () => {
        delete process.env.DISCORD_GUILD_ID;
        delete process.env.ADMIN_GUILD_IDS;
        expect(isConfiguredAdminGuild("1")).toBe(false);
    });

    it("ignores malformed or empty guild ids", () => {
        process.env.DISCORD_GUILD_ID = "abc";
        process.env.ADMIN_GUILD_IDS = " , 12345, 9876543210, not-a-guild";
        expect([...adminGuildIds()]).toEqual(["9876543210"]);
        expect(isConfiguredAdminGuild("abc")).toBe(false);
        expect(isConfiguredAdminGuild("9876543210")).toBe(true);
    });

    it("accepts valid Discord snowflakes and rejects malformed IDs", () => {
        expect(isDiscordSnowflake("1234567890")).toBe(true);
        expect(isDiscordSnowflake("9876543210")).toBe(true);
        expect(isDiscordSnowflake("abc")).toBe(false);
        expect(isDiscordSnowflake("12345")).toBe(false);
        expect(isDiscordSnowflake(null)).toBe(false);
    });
});

describe("cooldown (checkRateLimit com limite 1)", () => {
    const cd = (action: string, userId: string) => checkRateLimit({ action, userId, limit: 1, windowMs: 1000 });
    afterEach(() => {
        jest.useRealTimers();
    });

    it("blocks repeated use inside the window and frees it afterwards", async () => {
        jest.useFakeTimers();
        jest.setSystemTime(1_000_000);
        expect((await cd("t", "u1")).allowed).toBe(true);
        jest.setSystemTime(1_000_400);
        const blocked = await cd("t", "u1");
        expect(blocked.allowed).toBe(false);
        expect(blocked.resetIn).toBe(600);
        expect((await cd("t", "u2")).allowed).toBe(true);
        expect((await cd("other", "u1")).allowed).toBe(true);
        jest.setSystemTime(1_001_000);
        expect((await cd("t", "u1")).allowed).toBe(true);
        await resetCooldown("t", "u1");
        await resetCooldown("t", "u2");
        await resetCooldown("other", "u1");
    });

    it("can be reset", async () => {
        await cd("r", "u1");
        await resetCooldown("r", "u1");
        expect((await cd("r", "u1")).allowed).toBe(true);
        await resetCooldown("r", "u1");
    });
});

describe("audit", () => {
    it("does not leak raw user ids in logs", async () => {
        const logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
        const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
        const client = {
            prisma: {
                dreemycards_audit: { create: jest.fn().mockResolvedValue({}) },
            },
        } as unknown as DreemyClient;

        await audit(client, {
            actorId: "user-123",
            action: "match.result",
            targetId: "target-456",
            details: { matchId: "match-789" },
        });

        expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("[audit] match.result -> [REDACTED]"));
        expect(logSpy.mock.calls[0][0]).not.toContain("user-123");
        expect(logSpy.mock.calls[0][0]).not.toContain("target-456");
        expect(errorSpy).not.toHaveBeenCalled();

        logSpy.mockRestore();
        errorSpy.mockRestore();
    });
});

describe("checkRateLimit", () => {
    it("works with the in-memory fallback when Redis is unavailable", async () => {
        await resetRateLimit("match", "u1");
        const first = await checkRateLimit({ action: "match", userId: "u1", limit: 2, windowMs: 1000 });
        const second = await checkRateLimit({ action: "match", userId: "u1", limit: 2, windowMs: 1000 });
        const third = await checkRateLimit({ action: "match", userId: "u1", limit: 2, windowMs: 1000 });

        expect(first.allowed).toBe(true);
        expect(second.allowed).toBe(true);
        expect(third.allowed).toBe(false);
        expect(third.resetIn).toBeGreaterThan(0);

        await resetRateLimit("match", "u1");
    });
});

describe("validateRuntimeEnvironment", () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
        process.env = { ...originalEnv };
    });

    it("requires all critical runtime values and does not echo secrets in the error", () => {
        delete process.env.DISCORD_TOKEN;
        delete process.env.MAIN_TOKEN;
        delete process.env.DATABASE_URL;
        expect(() => validateRuntimeEnvironment()).toThrow(/DISCORD_TOKEN|DATABASE_URL/);
        expect(() => validateRuntimeEnvironment()).not.toThrow(/bot-.*token|postgres/);

        process.env.DISCORD_TOKEN = "bot-secret-token";
        process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
        expect(() => validateRuntimeEnvironment()).not.toThrow();
    });
});
