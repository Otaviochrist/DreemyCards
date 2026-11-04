import { Collection, ComponentType, MessageFlags, type ModalSubmitInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { adminModalFor } from "../src/controllers/adminUi";
import { handleAdminModal } from "../src/controllers/adminFlow";
import { competitionCreateValues } from "../src/controllers/competitionCreateUi";
import { competitionSeasons, competitionTemplateData } from "../src/config/competitionTemplates";
import { createEdition } from "../src/competitions/service";
import { validateCompetitionChannel } from "../src/competitions/channels";
import { SERIE_A_CLUBS } from "../src/config/serieA";
import { handleCompetitionWizard } from "../src/controllers/competitionWizard";
import { preseasonGroupOptions, validatePreseason } from "../src/config/preseason";
import { isAdminInteraction } from "../src/security/authorization";

jest.mock("../src/competitions/service", () => ({ ...jest.requireActual("../src/competitions/service"), createEdition: jest.fn() }));
jest.mock("../src/competitions/channels", () => ({ validateCompetitionChannel: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../src/security/authorization", () => ({
    isAdminInteraction: jest.fn(() => true),
    isUserBlacklisted: jest.fn().mockResolvedValue(false),
}));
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
    expect("options" in controls[0] && controls[0].options.map((o) => o.value)).toEqual(["brasileirao", "preseason"]);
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

it("suggests groups and rejects configurations unsupported by the selected club count", () => {
    expect(preseasonGroupOptions(8)[0]).toEqual({ groups: 2, advancePerGroup: 2 });
    expect(preseasonGroupOptions(7)).toEqual([]);
    expect(() =>
        validatePreseason("groups", { removed: SERIE_A_CLUBS.slice(7), turns: 1, legs: 2, groups: 2, advancePerGroup: 2 }),
    ).toThrow("divisão válida");
    expect(() => validatePreseason("knockout", { removed: [] })).toThrow("ida e volta");
});

it("keeps the preseason unsaved while removing multiple clubs and choosing rules", async () => {
    const i = submission("preseason");
    const client = { prisma: {} } as DreemyClient;
    await handleAdminModal(client, i as unknown as ModalSubmitInteraction);
    const view = () => i.editReply.mock.calls.at(-1)![0];
    const click = async (op: string, values?: readonly string[]) => {
        const component = view()
            .components.flatMap((row: { toJSON: () => { components: { custom_id: string }[] } }) => row.toJSON().components)
            .find((entry: { custom_id: string }) => entry.custom_id.startsWith(`admin:flow:${op}:`));
        expect(component).toBeDefined();
        await handleCompetitionWizard(client, {
            customId: component.custom_id,
            user: i.user,
            guildId: i.guildId,
            isModalSubmit: () => false,
            isStringSelectMenu: () => values !== undefined,
            values,
            deferUpdate: jest.fn(),
            editReply: i.editReply,
        } as unknown as Parameters<typeof handleCompetitionWizard>[1]);
    };
    await click("pre-clubs", SERIE_A_CLUBS.slice(7));
    await click("pre-format", ["groups"]);
    expect(view().content).toContain("não permite grupos");
    await click("pre-clubs", SERIE_A_CLUBS.slice(8));
    await click("pre-rules");
    expect(view().embeds[0].toJSON().description).toContain("2 grupos · 2 classificados");
    await click("pre-turns", ["1"]);
    await click("pre-legs", ["2"]);
    expect(createEdition).not.toHaveBeenCalled();
    expect(view().components.at(-1).toJSON().components.at(-1).disabled).toBe(false);
});

it("persists only the selected preseason participants and carries the chosen rules into the draft", async () => {
    const realCreate = jest.requireActual<typeof import("../src/competitions/service")>("../src/competitions/service").createEdition;
    const tx = {
        dreemycompetitions_editions: { create: jest.fn().mockResolvedValue({ uuid: "draft" }) },
        dreemycompetitions_participants: { create: jest.fn() },
        dreemyrp_clubs: { upsert: jest.fn(), findUniqueOrThrow: jest.fn().mockResolvedValue({ uuid: "club" }) },
        dreemyeconomy_ledger: { create: jest.fn() },
    };
    const db = { $transaction: (run: (value: typeof tx) => Promise<unknown>) => run(tx) } as unknown as DreemyClient["prisma"];
    await realCreate(
        db,
        { id: "staff", guildId: "guild", staff: true },
        {
            name: "Pré-temporada",
            season: competitionSeasons()[0],
            channelId: "channel",
            format: "groups",
            preset: "preseason",
            preseason: { removed: SERIE_A_CLUBS.slice(8), turns: 1, legs: 2, groups: 2, advancePerGroup: 2 },
        },
    );
    const { data } = tx.dreemycompetitions_editions.create.mock.calls[0][0];
    expect(data.config).toMatchObject({ preset: "preseason", turns: 1, legs: 2, groups: 2, advancePerGroup: 2, zones: [], prizes: [] });
    expect(data.workflow.confirmed).toEqual(["clubes", "regras", "vagas", "premios"]);
    expect(tx.dreemycompetitions_participants.create.mock.calls.map(([call]) => call.data.name)).toEqual(SERIE_A_CLUBS.slice(0, 8));
});
