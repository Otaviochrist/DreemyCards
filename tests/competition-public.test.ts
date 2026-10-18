import { MessageFlags, type ButtonInteraction, type ChatInputCommandInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { executeCompetitionPlayer } from "../src/commands/rp/campeonatoCommand";
import { DEFAULT_CONFIG } from "../src/competitions/config";
import { snapshot } from "../src/competitions/service";
import { COMPETITION_PREFIX, handleCompetitionButton } from "../src/competitions/ui";

jest.mock("../src/competitions/service", () => ({ ...jest.requireActual("../src/competitions/service"), snapshot: jest.fn() }));
jest.mock("../src/security/authorization", () => ({
    isAdminInteraction: jest.fn(() => true),
    isUserBlacklisted: jest.fn(async () => false),
}));
function data(status = "open") {
    return {
        edition: { uuid: "e", guildId: "guild", name: "Brasileirão", season: "2026", format: "league", status },
        config: DEFAULT_CONFIG,
        teams: [],
        games: [],
    } as unknown as Awaited<ReturnType<typeof snapshot>>;
}
const commandInteraction = (sub: string) => ({
    user: { id: "user" },
    guildId: "guild",
    deferred: false,
    replied: false,
    options: { getSubcommand: () => sub, getString: () => "e" },
    deferReply: jest.fn().mockResolvedValue(undefined),
    editReply: jest.fn().mockResolvedValue(undefined),
});
it("publishes the competition list and excludes unpublished drafts even for staff", async () => {
    const findMany = jest.fn().mockResolvedValue([{ name: "Brasileirão", season: "2026", uuid: "e", status: "open" }]);
    const client = { prisma: { dreemycompetitions_editions: { findMany } } } as unknown as DreemyClient;
    const i = commandInteraction("listar");
    await executeCompetitionPlayer(client, i as unknown as ChatInputCommandInteraction);
    expect(i.deferReply).toHaveBeenCalledWith();
    expect(i.editReply).toHaveBeenCalledWith(expect.stringContaining("Brasileirão"));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { guildId: "guild", status: { not: "draft" } } }));
});
it("publishes calendar results", async () => {
    jest.mocked(snapshot).mockResolvedValue(data());
    const i = commandInteraction("jogos");
    await executeCompetitionPlayer({} as DreemyClient, i as unknown as ChatInputCommandInteraction);
    expect(i.deferReply).toHaveBeenCalledWith();
    expect(i.editReply.mock.calls[0][0].embeds[0].toJSON().title).toContain("Brasileirão");
});
it("keeps staff drafts out of public command output", async () => {
    jest.mocked(snapshot).mockResolvedValue(data("draft"));
    const i = commandInteraction("ver");
    await executeCompetitionPlayer({} as DreemyClient, i as unknown as ChatInputCommandInteraction);
    expect(i.editReply).toHaveBeenCalledWith(expect.objectContaining({ content: "Rascunho exclusivo da staff." }));
});
it.each(["open", "draft"])("calendar button navigation remains public and protects %s edition visibility", async (status) => {
    jest.mocked(snapshot).mockResolvedValue(data(status));
    const i = {
        message: { flags: { has: () => false } },
        customId: `${COMPETITION_PREFIX}games:e:0`,
        guildId: "guild",
        user: { id: "user" },
        deferReply: jest.fn(),
        editReply: jest.fn(),
        reply: jest.fn(),
    };
    await handleCompetitionButton({} as DreemyClient, i as unknown as ButtonInteraction);
    expect(i.deferReply).toHaveBeenCalledWith();
    if (status === "draft") expect(i.editReply).toHaveBeenCalledWith({ content: "Rascunho exclusivo da staff." });
    else expect(i.editReply.mock.calls[0][0].embeds[0].toJSON().title).toContain("Brasileirão");
});

it("keeps navigation in an administrative draft preview private", async () => {
    jest.mocked(snapshot).mockResolvedValue(data("draft"));
    const i = {
        customId: `${COMPETITION_PREFIX}games:e:0`,
        guildId: "guild",
        user: { id: "staff" },
        message: { flags: { has: (flag: number) => flag === MessageFlags.Ephemeral } },
        deferReply: jest.fn(),
        editReply: jest.fn(),
        reply: jest.fn(),
    };
    await handleCompetitionButton({} as DreemyClient, i as unknown as ButtonInteraction);
    expect(i.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(i.editReply.mock.calls[0][0].embeds[0].toJSON().title).toContain("Brasileirão");
});
