import { MessageFlags } from "discord.js";
import type DreemyClient from "../src/client";
import { executeCompetitionAdmin, type CompetitionAdminInteraction } from "../src/commands/admin/campeonatoAdminCommand";
import { createEdition } from "../src/competitions/service";

jest.mock("../src/competitions/service", () => ({ ...jest.requireActual("../src/competitions/service"), createEdition: jest.fn() }));
jest.mock("../src/competitions/channels", () => ({ validateCompetitionChannel: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../src/security/authorization", () => ({ isAdminInteraction: jest.fn(() => true) }));
it.each(["brasileirao", "league", "knockout", "groups"])("routes the format %s through the shared slash/panel executor", async (format) => {
    const values: Record<string, string> = { nome: "Brasileirão", temporada: "2026", formato: format };
    const interaction = {
        user: { id: "staff" },
        guildId: "guild",
        deferReply: jest.fn(),
        editReply: jest.fn(),
        options: {
            getSubcommand: () => "criar",
            getString: (key: string) => values[key] ?? null,
            getChannel: (key: string) => (key === "canal" ? { id: "channel" } : null),
        },
    };
    jest.mocked(createEdition).mockResolvedValue({ uuid: "edition" } as Awaited<ReturnType<typeof createEdition>>);
    const client = { prisma: {} } as DreemyClient;
    await executeCompetitionAdmin(client, interaction as unknown as CompetitionAdminInteraction);
    expect(interaction.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(createEdition).toHaveBeenLastCalledWith(
        client.prisma,
        { id: "staff", guildId: "guild", staff: true },
        expect.objectContaining({
            format: format === "brasileirao" ? "league" : format,
            preset: format === "brasileirao" ? "brasileirao" : undefined,
        }),
    );
    if (format === "brasileirao") expect(interaction.editReply).toHaveBeenCalledWith(expect.stringContaining("20 clubes"));
    else expect(interaction.editReply).toHaveBeenCalledWith(expect.stringContaining("Adicione participantes"));
});
