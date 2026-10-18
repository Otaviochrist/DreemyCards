import { Collection, ComponentType, MessageFlags, type ModalSubmitInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { adminModalFor } from "../src/controllers/adminUi";
import { handleAdminModal } from "../src/controllers/adminFlow";
import { competitionCreateValues } from "../src/controllers/competitionCreateUi";
import { competitionSeasons, competitionTemplateData } from "../src/config/competitionTemplates";
import { createEdition } from "../src/competitions/service";
import { validateCompetitionChannel } from "../src/competitions/channels";
import { isAdminInteraction } from "../src/security/authorization";

jest.mock("../src/competitions/service", () => ({ ...jest.requireActual("../src/competitions/service"), createEdition: jest.fn() }));
jest.mock("../src/competitions/channels", () => ({ validateCompetitionChannel: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../src/security/authorization", () => ({ isAdminInteraction: jest.fn(() => true) }));
beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(isAdminInteraction).mockReturnValue(true);
});
function submission(model = "brasileirao") {
    return {
        customId: "admin:modal:competicao_criar",
        user: { id: "staff" },
        guildId: "guild",
        deferReply: jest.fn(),
        editReply: jest.fn(),
        reply: jest.fn(),
        fields: {
            getStringSelectValues: (key: string) => [key === "modelo" ? model : competitionSeasons()[0]],
            getSelectedChannels: () => new Collection([["channel", { id: "channel" }]]),
            getTextInputValue: jest.fn(() => {
                throw new Error("No text inputs allowed");
            }),
        },
    };
}
it("serializes a valid modal with two dropdowns and a native channel picker", () => {
    const modal = adminModalFor("competicao_criar")!.toJSON();
    expect(modal.components).toHaveLength(3);
    const controls = modal.components.map((c) => {
        expect(c.type).toBe(ComponentType.Label);
        if (!("component" in c)) throw new Error("Expected label");
        return c.component;
    });
    expect(controls.map((c) => c.type)).toEqual([ComponentType.StringSelect, ComponentType.StringSelect, ComponentType.ChannelSelect]);
    expect(controls.map((c) => ("custom_id" in c ? c.custom_id : null))).toEqual(["modelo", "temporada", "canal"]);
    expect("options" in controls[0] && controls[0].options.map((o) => o.value)).toEqual(["brasileirao"]);
});
it("creates the Brasileirão preset via the admin modal after validating its selected channel", async () => {
    const i = submission();
    jest.mocked(createEdition).mockResolvedValue({ uuid: "edition" } as Awaited<ReturnType<typeof createEdition>>);
    const client = { prisma: {} } as DreemyClient;
    await handleAdminModal(client, i as unknown as ModalSubmitInteraction);
    expect(validateCompetitionChannel).toHaveBeenCalledWith(client, "channel", "guild");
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
    expect(i.fields.getTextInputValue).not.toHaveBeenCalled();
    expect(i.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
});
it("rejects an unregistered model and a forged season before persistence", () => {
    expect(() => competitionCreateValues(submission("inventado") as unknown as ModalSubmitInteraction)).toThrow("competição cadastrada");
    expect(() => competitionTemplateData("brasileirao", "livre", "channel")).toThrow("temporada disponível");
});
it("keeps creation restricted to authorized staff", async () => {
    jest.mocked(isAdminInteraction).mockReturnValue(false);
    const i = submission();
    await handleAdminModal({ prisma: {} } as DreemyClient, i as unknown as ModalSubmitInteraction);
    expect(createEdition).not.toHaveBeenCalled();
    expect(i.reply).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral }));
});
