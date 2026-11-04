import { MessageFlags, type ChatInputCommandInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import ListarIdsPaisesCommand from "../src/commands/utils/listarIdsPaisesCommand";
import { countryRolePages, isCountryRole } from "../src/controllers/countryRoles";

it.each(["🇧🇷 Brasil", "🇦🇷 ┊ Argentina", "🇦🇹 𝑨𝒖𝒔𝒕𝒓𝒊𝒂", "『Ｂｒａｓｉｌ』", "✦ Estados Unidos ✦", "Inglaterra", "Costa do Marfim"])(
    "recognizes country role %s",
    (name) => expect(isCountryRole(name)).toBe(true),
);

it.each(["@everyone", "Administrador", "Brasileirão", "Torcedor do Brasil", "🌍 Países", "🇿🇿", "🇪🇺 União Europeia"])(
    "does not treat unrelated role %s as a country",
    (name) => expect(isCountryRole(name)).toBe(false),
);

it("splits long lists without losing names or IDs and keeps messages under Discord's limit", () => {
    const roles = Array.from({ length: 100 }, (_, i) => ({
        id: `${100000000000000000n + BigInt(i)}`,
        name: `🇧🇷 ${"Brasil ".repeat(12)}${i}`,
    }));
    const pages = countryRolePages(roles);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(page.length).toBeLessThanOrEqual(2000);
    for (const role of roles) expect(pages.join("\n")).toContain(`${role.name} — ${role.id}`);
});

function interactionFor(roles: { id: string; name: string }[], onlyCountries: boolean | null = null) {
    return {
        guildId: "guild",
        options: { getBoolean: jest.fn().mockReturnValue(onlyCountries) },
        guild: { roles: { fetch: jest.fn().mockResolvedValue(new Map(roles.map((role) => [role.id, role]))) } },
        deferReply: jest.fn().mockResolvedValue(undefined),
        editReply: jest.fn().mockResolvedValue(undefined),
        followUp: jest.fn().mockResolvedValue(undefined),
    };
}

it("fetches roles and sends every page privately with exact names and all IDs in downloadable files", async () => {
    const roles = Array.from({ length: 70 }, (_, i) => ({
        id: `${100000000000000000n + BigInt(i)}`,
        name: `🇦🇹 ┊ ${"Áustria ".repeat(8)}${i}`,
    }));
    const interaction = interactionFor([...roles, { id: "admin", name: "Administrador" }], true);
    await new ListarIdsPaisesCommand().handleExecution({} as DreemyClient, interaction as unknown as ChatInputCommandInteraction);
    expect(interaction.guild.roles.fetch).toHaveBeenCalledTimes(1);
    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    const initial = interaction.editReply.mock.calls[0][0];
    expect(initial.content).not.toContain("Administrador");
    const full = initial.files[0].attachment.toString("utf8");
    const ids = initial.files[1].attachment.toString("utf8").split("\n");
    expect(ids).toHaveLength(roles.length);
    for (const role of roles) {
        expect(full).toContain(`${role.name} — ${role.id}`);
        expect(ids).toContain(role.id);
    }
    expect(interaction.followUp).toHaveBeenCalled();
    for (const [payload] of interaction.followUp.mock.calls) {
        expect(payload.flags).toBe(MessageFlags.Ephemeral);
        expect(payload.content.length).toBeLessThanOrEqual(2000);
    }
});

it("lists all roles by default, including @everyone and staff roles", async () => {
    const interaction = interactionFor([
        { id: "guild", name: "@everyone" },
        { id: "admin", name: "Administrador" },
        { id: "country", name: "🇧🇷 Brasil" },
    ]);
    await new ListarIdsPaisesCommand().handleExecution({} as DreemyClient, interaction as unknown as ChatInputCommandInteraction);
    const payload = interaction.editReply.mock.calls[0][0];
    expect(payload.content).toContain("Cargos do servidor · 3 encontrados");
    expect(payload.files[1].attachment.toString("utf8").split("\n")).toEqual(expect.arrayContaining(["guild", "admin", "country"]));
    expect(payload.allowedMentions).toEqual({ parse: [] });
});

it("responds privately when no country roles exist", async () => {
    const interaction = interactionFor([{ id: "admin", name: "Administrador" }], true);
    await new ListarIdsPaisesCommand().handleExecution({} as DreemyClient, interaction as unknown as ChatInputCommandInteraction);
    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(interaction.editReply).toHaveBeenCalledWith({ content: expect.stringContaining("Nenhum cargo de país") });
    expect(interaction.followUp).not.toHaveBeenCalled();
});

it.each([
    "愛ꜣ﹒◜🇦🇹◞﹕𝑰nternacional﹢",
    "愛ꜣ﹒◜🇧🇷◞﹕𝑭ama Nacional﹢",
    "愛ꜣ﹒◜🇪🇪◞﹕𝑮rêmio﹢",
    "愛ꜣ﹒◜🇭🇺◞﹕𝑭luminense﹢",
    "愛ꜣ﹒◜🇳🇬◞﹕𝑪oritiba﹢",
    "愛ꜣ﹒◜🇳🇱◞﹕𝑩ahia﹢",
    "愛ꜣ﹒◜🇾🇪◞﹕𝑺ão Paulo﹢",
])("excludes decorated club and fame role %s even when it uses a country flag", (name) => {
    expect(isCountryRole(name)).toBe(false);
});
