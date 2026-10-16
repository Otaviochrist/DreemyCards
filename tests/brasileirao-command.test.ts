import { MessageFlags } from "discord.js";
import type DreemyClient from "../src/client";
import {
    CompetitionAdminCommand,
    executeCompetitionAdmin,
    type CompetitionAdminInteraction,
} from "../src/commands/admin/campeonatoAdminCommand";
import { createEdition } from "../src/competitions/service";
import { competitionSeasons } from "../src/config/competitionTemplates";

jest.mock("../src/competitions/service", () => ({ ...jest.requireActual("../src/competitions/service"), createEdition: jest.fn() }));
jest.mock("../src/competitions/channels", () => ({ validateCompetitionChannel: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../src/security/authorization", () => ({ isAdminInteraction: jest.fn(() => true) }));
beforeEach(() => jest.clearAllMocks());
function interaction(model: string) {
    const values: Record<string, string> = {
        nome: "Nome adulterado",
        temporada: competitionSeasons()[0],
        modelo: model,
        formato: "knockout",
    };
    return {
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
}
it("creates only the selected template, ignoring free name/format fields from old commands", async () => {
    const i = interaction("brasileirao");
    jest.mocked(createEdition).mockResolvedValue({ uuid: "edition" } as Awaited<ReturnType<typeof createEdition>>);
    const client = { prisma: {} } as DreemyClient;
    await executeCompetitionAdmin(client, i as unknown as CompetitionAdminInteraction);
    expect(i.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
    expect(createEdition).toHaveBeenCalledWith(
        client.prisma,
        { id: "staff", guildId: "guild", staff: true },
        {
            name: "Brasileirão",
            format: "league",
            preset: "brasileirao",
            season: competitionSeasons()[0],
            channelId: "channel",
        },
    );
});
it.each(["league", "knockout", "groups", "inventado"])("rejects unregistered template %s without creating an edition", async (model) => {
    const i = interaction(model);
    await executeCompetitionAdmin({ prisma: {} } as DreemyClient, i as unknown as CompetitionAdminInteraction);
    expect(createEdition).not.toHaveBeenCalled();
    expect(i.editReply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("competição cadastrada") }));
});
it("does not expose free creation fields or negotiation channel in the slash command", () => {
    const command = new CompetitionAdminCommand().builder.toJSON();
    const create = command.options!.find((o) => o.name === "criar")!;
    expect("options" in create && create.options?.map((o) => o.name)).toEqual(["modelo", "temporada", "canal"]);
});
