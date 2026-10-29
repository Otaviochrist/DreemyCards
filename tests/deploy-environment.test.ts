import { validateDeployEnvironment } from "../src/security/env";
const env = { ...process.env };
afterEach(() => {
    process.env = { ...env };
});
it.each(["not-a-discord-id", "039431756ec835bdbe38cce4be90ef98021586ff88372bf6e31f6e674d26bc7d", "12345", "123456789012345678901"])(
    "recusa application ID inválido: %s",
    (id) => {
        process.env.DISCORD_TOKEN = "test-token";
        process.env.DISCORD_CLIENT_ID = id;
        delete process.env.DISCORD_GUILD_ID;
        expect(() => validateDeployEnvironment()).toThrow("ID numérico");
    },
);
it("normaliza application ID antes de registrar os comandos", () => {
    process.env.DISCORD_TOKEN = " test-token ";
    process.env.DISCORD_CLIENT_ID = " 1553616267540308148 ";
    delete process.env.DISCORD_GUILD_ID;
    expect(validateDeployEnvironment()).toEqual({ token: "test-token", clientId: "1553616267540308148", guildId: undefined });
});
