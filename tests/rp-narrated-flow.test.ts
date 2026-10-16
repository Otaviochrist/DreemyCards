import type { ChatInputCommandInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { streetAct, resolvePending } from "../src/rp/streetPlay";
import { loadSheetView } from "../src/rp/play";
import { withSelectedActor } from "../src/rp/actorContext";
import { newNarration, replacePendingController } from "../src/rp/narration";
import { withStreetBots } from "../src/rp/streetRoster";
import { emptyDice, streetKickoffState, type SheetView } from "../src/rp/types";
import { withPending } from "../src/rp/streetEngine";
import { withActionRoll } from "../src/rp/rollRandom";

jest.mock("../src/rp/play", () => ({ loadSheetView: jest.fn() }));
jest.mock("../src/competitions/live", () => ({ matchSheet: jest.fn() }));
const sheet = (id: string): SheetView => ({
    id,
    discordId: id,
    position: "mc",
    dice: emptyDice(17),
    fintas: 3,
    skillId: null,
    trained: [],
});
function harness() {
    let state = withStreetBots(streetKickoffState("m", "a", "b", ["a"], ["b"], 3), [sheet("a"), sheet("b")]);
    state.guildId = "g";
    state.narration = newNarration(state.homePlayers, state.awayPlayers);
    state.narration.assignments["npc:home:0"] = "outside";
    state.narration.assignments["npc:home:3"] = "outside";
    let row = { uuid: "m", state, status: "live", channelId: "c", competitionFixtureId: null, updatedAt: new Date() };
    const message = { id: "message", edit: jest.fn(async () => undefined) };
    const interaction = {
        user: { id: "outside" },
        channelId: "c",
        guildId: "g",
        deferred: true,
        fetchReply: jest.fn(async () => message),
        editReply: jest.fn(async () => undefined),
    };
    const client = {
        prisma: {
            dreemyrp_street_matches: {
                findUnique: jest.fn(async () => row),
                updateMany: jest.fn(async ({ where, data }: { where: { updatedAt: Date }; data: Partial<typeof row> }) => {
                    if (where.updatedAt.getTime() !== row.updatedAt.getTime()) return { count: 0 };
                    row = { ...row, ...data, updatedAt: new Date(row.updatedAt.getTime() + 1) };
                    return { count: 1 };
                }),
            },
        },
        channels: { fetch: jest.fn(async () => ({ messages: { fetch: jest.fn(async () => message) } })) },
    } as unknown as DreemyClient;
    return {
        client,
        interaction: interaction as unknown as ChatInputCommandInteraction,
        reply: interaction.editReply,
        state: () => row.state,
        set: (next: typeof state) => {
            row.state = next;
            state = next;
        },
    };
}
beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(loadSheetView).mockImplementation(async (_c, id) => (["a", "b"].includes(id) ? sheet(id) : null));
});
afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.clearAllMocks();
});
it("stores the selected NPC as attacker and another NPC as receiver, never the external narrator", async () => {
    const h = harness();
    await withSelectedActor({ matchId: "m", characterId: "npc:home:3", userId: "outside", revision: 0, targetId: "npc:home:0" }, () =>
        withActionRoll(0.8, 0, () => streetAct(h.client, h.interaction, "street:m", { kind: "pass", pass: "short" })),
    );
    expect(h.state().pendingAction).toMatchObject({ actorId: "npc:home:3", action: { targetId: "npc:home:0" }, attackSample: 0.8 });
    expect(h.state().pendingControllerId).toBe("b");
    expect(h.reply).toHaveBeenCalledWith(expect.objectContaining({ embeds: expect.any(Array) }));
});
it("lets a replacement outsider defend using the same NPC sheet and stored attack", async () => {
    const h = harness();
    const state = h.state();
    state.possession = "npc";
    state.sector = 6;
    state.deadBall = null;
    state.ballHolder = { kind: "sheet", sheetId: "b", controllerId: "b" };
    const pending = withPending(state, { side: "home", sheet: state.npcRosters!.home[0] }, "b", { kind: "shot", placed: false }, 10);
    pending.pendingAction!.attackSample = 0.2;
    pending.narration!.assignments["npc:home:0"] = "replacement";
    pending.narration!.revision++;
    h.set(replacePendingController(pending));
    const rejected = await resolvePending(h.client, "m", "outside", "desarme");
    expect(rejected.ok).toBe(false);
    expect(h.state().pendingAction!.attackSample).toBe(0.2);
    const result = await withSelectedActor({ matchId: "m", characterId: "npc:home:0", userId: "replacement", revision: 1 }, () =>
        withActionRoll(0.99, 0, () => resolvePending(h.client, "m", "replacement", "desarme")),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.text).toContain("Bot 1 (Casa)");
    expect(h.state().pendingAction).toBeNull();
});
it("rejects stale actor authorization before persisting an attack", async () => {
    const h = harness();
    h.state().narration!.revision = 1;
    await withSelectedActor({ matchId: "m", characterId: "npc:home:3", userId: "outside", revision: 0 }, () =>
        streetAct(h.client, h.interaction, "street:m", { kind: "pass", pass: "short" }),
    );
    expect(h.state().pendingAction).toBeNull();
    expect(h.client.prisma.dreemyrp_street_matches.updateMany).not.toHaveBeenCalled();
});
