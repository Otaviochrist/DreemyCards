import { validateTeam } from "../src/components/registerComponents";
import { adminGuildIds, isConfiguredAdminGuild } from "../src/security/authorization";
import { consumeCooldown, resetCooldown } from "../src/security/rateLimit";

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
        process.env.DISCORD_GUILD_ID = "1";
        process.env.ADMIN_GUILD_IDS = "2, 3,";
        expect([...adminGuildIds()]).toEqual(["1", "2", "3"]);
        expect(isConfiguredAdminGuild("3")).toBe(true);
        expect(isConfiguredAdminGuild("4")).toBe(false);
        expect(isConfiguredAdminGuild(null)).toBe(false);
    });

    it("denies everything when nothing is configured", () => {
        delete process.env.DISCORD_GUILD_ID;
        delete process.env.ADMIN_GUILD_IDS;
        expect(isConfiguredAdminGuild("1")).toBe(false);
    });
});

describe("consumeCooldown", () => {
    it("blocks repeated use inside the window and frees it afterwards", () => {
        expect(consumeCooldown("t", "u1", 1000, 0)).toBe(0);
        expect(consumeCooldown("t", "u1", 1000, 400)).toBe(600);
        expect(consumeCooldown("t", "u2", 1000, 400)).toBe(0);
        expect(consumeCooldown("t", "u1", 1000, 1000)).toBe(0);
    });

    it("can be reset", () => {
        consumeCooldown("r", "u1", 1000, 0);
        resetCooldown("r", "u1");
        expect(consumeCooldown("r", "u1", 1000, 10)).toBe(0);
    });
});
