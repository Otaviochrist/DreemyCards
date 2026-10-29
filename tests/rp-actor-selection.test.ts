import type { ChatInputCommandInteraction, ModalSubmitInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import type Command from "../src/controllers/commandStructure";
import { chooseActor, handleActorSelection } from "../src/rp/actorSelection";
import { selectedActor } from "../src/rp/actorContext";
import { announceRpRoll } from "../src/rp/rollFlow";
import { loadSheetView } from "../src/rp/play";
import { newNarration } from "../src/rp/narration";
import { emptyDice, streetKickoffState, type SheetView } from "../src/rp/types";
import { withStreetBots } from "../src/rp/streetRoster";

jest.mock("../src/rp/rollFlow", () => ({ announceRpRoll: jest.fn(async () => true) }));
jest.mock("../src/rp/play", () => ({ loadSheetView: jest.fn() }));
jest.mock("../src/security/authorization", () => ({ isUserBlacklisted: jest.fn(async () => false) }));
const human: SheetView = {
    id: "human-sheet",
    discordId: "captain",
    position: "ca",
    dice: emptyDice(17),
    fintas: 3,
    skillId: null,
    trained: [],
};
function setup(userId = "outside") {
    const state = withStreetBots(streetKickoffState("m", "captain", "rival", ["captain"], ["rival"], 3), [human]);
    state.narration = newNarration(state.homePlayers, state.awayPlayers);
    state.narration.assignments["npc:home:0"] = userId;
    const row = { uuid: "m", state, status: "live", channelId: "channel", homePlayers: state.homePlayers, awayPlayers: state.awayPlayers };
    const client = {
        prisma: { dreemyrp_street_matches: { findMany: jest.fn(async () => [row]), findUnique: jest.fn(async () => row) } },
        channels: { fetch: jest.fn(async () => ({ guildId: "guild" })) },
    } as unknown as DreemyClient;
    const source = {
        commandName: "passe",
        user: { id: userId },
        guildId: "guild",
        showModal: jest.fn(),
        options: { getString: () => "short" },
    };
    const command = { handleExecution: jest.fn() } as unknown as Command;
    function modal(actor = "npc:home:0", target = "captain") {
        return {
            customId: source.showModal.mock.calls[0][0].data.custom_id,
            user: { id: userId },
            guildId: "guild",
            isModalSubmit: () => true,
            fields: { getStringSelectValues: (id: string) => [id === "actor" ? actor : target] },
            reply: jest.fn(),
            editReply: jest.fn(),
        } as unknown as ModalSubmitInteraction;
    }
    return { state, row, client, source, command, modal };
}
beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(loadSheetView).mockImplementation(async (_client, id) => (id === "captain" ? human : null));
});
it("opens a real select modal for an outsider without requiring their own sheet", async () => {
    const h = setup();
    expect(await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command)).toBe(true);
    const json = h.source.showModal.mock.calls[0][0].toJSON();
    expect(json.components).toHaveLength(1);
    expect(json.components[0].component.custom_id).toBe("target");
    expect(json.components[0].component.options.some((option: { value: string }) => option.value === "captain")).toBe(true);
    const context: unknown[] = [];
    jest.mocked(announceRpRoll).mockImplementationOnce(async (_client, resumed) => {
        context.push(selectedActor());
        expect(resumed.options).toBe(h.source.options);
        expect(resumed.user.id).toBe("outside");
        return true;
    });
    await handleActorSelection(h.client, h.modal());
    expect(context).toEqual([{ matchId: "m", characterId: "npc:home:0", userId: "outside", revision: 0, targetId: "captain" }]);
    expect(selectedActor()).toBeUndefined();
});
it("offers own sheet and NPC separately, but excludes the human sheet after expulsion", async () => {
    const h = setup("captain");
    await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command);
    expect(h.source.showModal.mock.calls[0][0].toJSON().components[0].component.options.map((o: { value: string }) => o.value)).toEqual([
        "captain",
        "npc:home:0",
    ]);
    h.source.showModal.mockClear();
    h.state.discipline = { captain: { yellows: 0, sentOff: true } };
    await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command);
    const components = h.source.showModal.mock.calls[0][0].toJSON().components;
    expect(components.map((c: { component: { custom_id: string } }) => c.component.custom_id)).toEqual(["target"]);
});
it("rejects a stale assignment or selecting an unassigned NPC before any roll", async () => {
    const h = setup();
    await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command);
    h.state.narration!.revision++;
    const modal = h.modal();
    await handleActorSelection(h.client, modal);
    expect(announceRpRoll).not.toHaveBeenCalled();
    expect(modal.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining("atribuição mudou") }));
    const other = setup();
    other.state.narration!.assignments["npc:home:2"] = "outside";
    await chooseActor(other.client, other.source as unknown as ChatInputCommandInteraction, other.command);
    await handleActorSelection(other.client, other.modal("npc:home:1"));
    expect(announceRpRoll).not.toHaveBeenCalled();
});
it("does not open an actor modal for a player with no assigned NPC", async () => {
    const h = setup();
    h.state.narration!.assignments = {};
    expect(await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command)).toBe(false);
    expect(h.source.showModal).not.toHaveBeenCalled();
});
it("rejects passing to oneself and prevents replay of a submitted modal", async () => {
    const h = setup();
    await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command);
    const modal = h.modal("npc:home:0", "npc:home:0");
    await handleActorSelection(h.client, modal);
    expect(announceRpRoll).not.toHaveBeenCalled();
    await handleActorSelection(h.client, modal);
    expect(modal.reply).toHaveBeenLastCalledWith(expect.objectContaining({ content: expect.stringContaining("expirada") }));
});

it("lets a human without narrated NPCs select any eligible NPC teammate as recipient", async () => {
    const h = setup("captain");
    h.state.narration!.assignments = {};
    expect(await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command)).toBe(true);
    const components = h.source.showModal.mock.calls[0][0].toJSON().components;
    expect(components).toHaveLength(1);
    expect(components[0].component.options.some((o: { value: string }) => o.value === "npc:home:1")).toBe(true);
    const contexts: unknown[] = [];
    jest.mocked(announceRpRoll).mockImplementationOnce(async () => {
        contexts.push(selectedActor());
        return true;
    });
    await handleActorSelection(h.client, h.modal("captain", "npc:home:1"));
    expect(contexts).toEqual([expect.objectContaining({ characterId: "captain", targetId: "npc:home:1" })]);
});

it("routes defense to the nominated NPC even if the narrator's human sheet was sent off", async () => {
    const h = setup("captain");
    h.state.discipline = { captain: { yellows: 0, sentOff: true } };
    h.state.narration!.assignments["npc:home:1"] = "captain";
    h.state.pendingDefenderId = "npc:home:1";
    h.state.pendingControllerId = "captain";
    h.state.pendingSide = "home";
    h.state.pendingAction = { actorId: "rival", action: { kind: "pass", pass: "short" } };
    h.source.commandName = "defender";
    h.source.options.getString = () => "desarme";
    const contexts: unknown[] = [];
    jest.mocked(announceRpRoll).mockImplementationOnce(async () => {
        contexts.push(selectedActor());
        return true;
    });
    expect(await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command)).toBe(true);
    expect(h.source.showModal).toHaveBeenCalled();
    expect(contexts).toEqual([]);
    await handleActorSelection(h.client, h.modal("npc:home:1"));
    expect(contexts).toEqual([expect.objectContaining({ characterId: "npc:home:1", userId: "captain" })]);
});
it("defense does not follow the ball holder when the narrator controls both teams' characters", async () => {
    const h = setup("captain");
    h.state.pendingDefenderId = "npc:home:0";
    h.state.pendingControllerId = "captain";
    h.state.pendingSide = "home";
    h.state.pendingAction = { actorId: "rival", action: { kind: "pass", pass: "short" } };
    h.state.ballHolder = { kind: "sheet", sheetId: human.id, controllerId: "captain" };
    h.source.commandName = "defender";
    const contexts: unknown[] = [];
    jest.mocked(announceRpRoll).mockImplementationOnce(async () => {
        contexts.push(selectedActor());
        return true;
    });
    await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command);
    expect(contexts).toEqual([]);
    await handleActorSelection(h.client, h.modal("npc:home:0"));
    expect(contexts).toEqual([expect.objectContaining({ characterId: "npc:home:0" })]);
});
it("a narrator cannot use a different NPC when the designated defender was sent off", async () => {
    const h = setup("captain");
    h.state.pendingDefenderId = "npc:home:0";
    h.state.pendingControllerId = "captain";
    h.state.pendingSide = "home";
    h.state.pendingAction = { actorId: "rival", action: { kind: "pass", pass: "short" } };
    h.state.discipline = { "npc:home:0": { yellows: 0, sentOff: true } };
    h.state.narration!.assignments["npc:home:1"] = "captain";
    h.source.commandName = "defender";
    await expect(chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command)).rejects.toThrow("Bot 1");
    expect(announceRpRoll).not.toHaveBeenCalled();
});

it("pede confirmação do NPC indicado mesmo quando o narrador não tem ficha própria", async () => {
    const h = setup("outside");
    h.state.pendingDefenderId = "npc:home:0";
    h.state.pendingControllerId = "outside";
    h.state.pendingSide = "home";
    h.state.pendingAction = { actorId: "rival", action: { kind: "pass", pass: "short" } };
    h.source.commandName = "defender";
    await chooseActor(h.client, h.source as unknown as ChatInputCommandInteraction, h.command);
    const components = h.source.showModal.mock.calls[0][0].toJSON().components;
    expect(components[0].component.options.map((o: { value: string }) => o.value)).toEqual(["npc:home:0"]);
    expect(announceRpRoll).not.toHaveBeenCalled();
});
