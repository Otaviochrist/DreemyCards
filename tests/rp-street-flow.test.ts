import { advanceFriendlyBots } from "../src/rp/streetRuntime";
import type { ChatInputCommandInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { resolvePending, settleIfOverdue, streetAct } from "../src/rp/streetPlay";
import { emptyDice, streetKickoffState, type SheetView, type StreetMatchState } from "../src/rp/types";
import { withActionRoll } from "../src/rp/rollRandom";
import { loadSheetView } from "../src/rp/play";
import { WO_MS } from "../src/config/rp";
import { reservesPlayer } from "../src/rp/participation";
import type { StreetMatchRow } from "../src/rp/streetMatch";

jest.mock("../src/rp/play", () => ({ loadSheetView: jest.fn() }));
jest.mock("../src/competitions/live", () => ({ matchSheet: jest.fn() }));
const sheet = (id: string): SheetView => ({
    id,
    discordId: id,
    position: "ca",
    dice: emptyDice(12),
    fintas: 3,
    skillId: null,
    trained: [],
});

function harness(extra: Partial<StreetMatchState> = {}) {
    let row = {
        uuid: "m",
        status: "live",
        updatedAt: new Date(),
        competitionFixtureId: null,
        channelId: "channel",
        state: {
            ...streetKickoffState("m", "a", "b", ["a"], ["b"], 0),
            deadBall: null,
            ballHolder: { kind: "sheet", sheetId: "a", controllerId: "a" },
            ...extra,
        },
    };
    const message = { id: "attack", edit: jest.fn().mockResolvedValue(undefined) };
    const interaction = {
        user: { id: "a" },
        channelId: "channel",
        guildId: "guild",
        deferred: true,
        replied: false,
        fetchReply: jest.fn().mockResolvedValue(message),
        editReply: jest.fn().mockResolvedValue(undefined),
    };
    const send = jest.fn().mockResolvedValue(message);
    const client = {
        channels: {
            fetch: jest.fn().mockResolvedValue({
                guildId: "guild",
                isSendable: () => true,
                send,
                messages: { fetch: jest.fn().mockResolvedValue(message) },
            }),
        },
        prisma: {
            dreemyrp_street_matches: {
                findUnique: jest.fn(async () => row),
                updateMany: jest.fn(async ({ where, data }: { where: { updatedAt: Date; status: string }; data: Partial<typeof row> }) => {
                    if (where.updatedAt.getTime() !== row.updatedAt.getTime() || where.status !== row.status) return { count: 0 };
                    row = { ...row, ...data, updatedAt: new Date(row.updatedAt.getTime() + 1) };
                    return { count: 1 };
                }),
            },
        },
    };
    return {
        client: client as unknown as DreemyClient,
        interaction: interaction as unknown as ChatInputCommandInteraction,
        reply: interaction.editReply,
        send,
        message,
        state: () => row.state as StreetMatchState,
        row: () => row as unknown as StreetMatchRow,
    };
}
beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(loadSheetView).mockImplementation(async (_client, id) => sheet(id));
});

it("o worker encerra amistoso sem ação há 24h e libera o participante humano", async () => {
    const h = harness({ lastActionAt: Date.now() - WO_MS });
    await advanceFriendlyBots(h.client, "m");
    expect(h.row().status).toBe("done");
    expect(h.state()).toMatchObject({ phase: "ended", endedReason: "wo", pendingAction: null, pendingControllerId: null });
    expect(reservesPlayer(h.row(), "a")).toBe(false);
});

it("recupera W.O. já marcado no estado, mas ainda salvo como live, uma única vez", async () => {
    const h = harness({ phase: "ended", endedReason: "wo" });
    await advanceFriendlyBots(h.client, "m");
    await advanceFriendlyBots(h.client, "m");
    expect(h.row().status).toBe("done");
    expect(reservesPlayer(h.row(), "a")).toBe(false);
    expect(h.send).toHaveBeenCalledTimes(1);
});

it("encerra por W.O. mesmo com defesa humana e anúncio de ataque pendentes", async () => {
    const pendingSince = Date.now() - WO_MS;
    const h = harness({
        lastActionAt: pendingSince,
        pendingSince,
        pendingControllerId: "b",
        pendingSide: "away",
        pendingAction: { actorId: "a", action: { kind: "shot", placed: false } },
        botDelivery: {
            id: "old-attack",
            text: "Ataque pendente",
            status: "pending",
            pendingSince,
            createdAt: pendingSince,
            attempts: 0,
            nextAt: 0,
        },
    });
    await advanceFriendlyBots(h.client, "m");
    expect(h.state()).toMatchObject({
        phase: "ended",
        endedReason: "wo",
        pendingControllerId: null,
        pendingAction: null,
        pendingSince: null,
    });
    expect(h.state().botDelivery).toMatchObject({ kind: "wo", status: "sent", text: expect.stringContaining("W.O.") });
    expect(h.state().botDelivery?.id).not.toBe("old-attack");
    expect(reservesPlayer(h.row(), "b")).toBe(false);
});

it("não aplica W.O. antes de completar 24h", async () => {
    const h = harness({ lastActionAt: Date.now() - WO_MS + 1 });
    await advanceFriendlyBots(h.client, "m");
    expect(h.row().status).toBe("live");
    expect(h.state().endedReason).toBeNull();
});

it("revalida a última ação antes de encerrar, preservando uma retomada concorrente", async () => {
    const h = harness();
    const stale = { ...h.row(), state: { ...h.state(), lastActionAt: Date.now() - WO_MS } } as unknown as StreetMatchRow;
    expect(await settleIfOverdue(h.client, stale)).toBe(false);
    expect(h.row().status).toBe("live");
    expect(h.state().phase).not.toBe("ended");
});

it("não encerra automaticamente partidas vinculadas a competição", async () => {
    const h = harness({ lastActionAt: Date.now() - WO_MS });
    h.row().competitionFixtureId = "official-fixture";
    await advanceFriendlyBots(h.client, "m");
    expect(h.row().status).toBe("live");
    expect(h.send).not.toHaveBeenCalled();
});
afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.clearAllMocks();
});

it("keeps the header message waiting through two human responses, then scores and ends at 21", async () => {
    const h = harness({ sector: 6, aerial: true, needsControl: true, half: 2, offensiveThisHalf: 20 });
    await withActionRoll(0.9, 0, async () => streetAct(h.client, h.interaction, "street:m", { kind: "header", header: "chute" }));
    expect(h.state()).toMatchObject({ pendingControllerId: "b", humanGoals: 0, offensiveThisHalf: 20 });
    expect(h.reply.mock.calls.at(-1)?.[0].components[0].toJSON().components[0].label).toContain("cabeceio");
    expect((await resolvePending(h.client, "m", "a", "desarme")).ok).toBe(false);
    const first = await withActionRoll(0.3, 0, async () => resolvePending(h.client, "m", "b", "desarme"));
    expect(first.ok).toBe(true);
    expect(h.state()).toMatchObject({ pendingAction: { action: { kind: "headerSave" } }, humanGoals: 0, offensiveThisHalf: 20 });
    expect(h.message.edit.mock.calls.at(-1)?.[0].components[0].toJSON().components[0].label).toContain("goleiro");
    const second = await withActionRoll(0, 0, async () => resolvePending(h.client, "m", "b", "desarme"));
    expect(second.ok).toBe(true);
    expect(h.state()).toMatchObject({ pendingAction: null, humanGoals: 1, phase: "ended", offensiveThisHalf: 21 });
    expect(h.message.edit.mock.calls.at(-1)?.[0].components).toEqual([]);
    expect((await resolvePending(h.client, "m", "b", "desarme")).ok).toBe(false);
});
it("asks the only opposing forward to tackle a shot, then to save it, instead of resolving an NPC save", async () => {
    const h = harness({ sector: 7 });
    await withActionRoll(0.9, 0, async () => streetAct(h.client, h.interaction, "street:m", { kind: "shot", placed: false }));
    expect(h.state()).toMatchObject({ pendingControllerId: "b", humanGoals: 0, offensiveThisHalf: 0 });
    expect(
        h.reply.mock.calls
            .at(-1)?.[0]
            .components[0].toJSON()
            .components.map((button: { label: string }) => button.label),
    ).toEqual(["Ignorar o lance", "Preparar desarme", "Preparar carrinho"]);
    const tackle = await withActionRoll(0.5, 0, async () => resolvePending(h.client, "m", "b", "desarme"));
    expect(tackle.ok).toBe(true);
    expect(h.state()).toMatchObject({
        humanGoals: 0,
        pendingControllerId: "b",
        pendingAction: { action: { kind: "headerSave", source: "shot" } },
    });
    const save = await withActionRoll(0, 0, async () => resolvePending(h.client, "m", "b", "desarme"));
    expect(save.ok).toBe(true);
    expect(h.state()).toMatchObject({ humanGoals: 1, pendingControllerId: null });
});
it("lets the line defender block a shot before it reaches the keeper", async () => {
    const h = harness({ sector: 7 });
    await withActionRoll(0.75, 0, async () => streetAct(h.client, h.interaction, "street:m", { kind: "shot", placed: false }));
    const random = jest.spyOn(Math, "random").mockReturnValue(0);
    try {
        const tackle = await withActionRoll(0.99, 0, async () => resolvePending(h.client, "m", "b", "desarme"));
        expect(tackle.ok).toBe(true);
    } finally {
        random.mockRestore();
    }
    expect(h.state()).toMatchObject({ humanGoals: 0, pendingAction: null, possession: "npc", deadBall: null });
});
it("leaves a pending lateral untouched when the attacker tries a long pass", async () => {
    const h = harness({ sector: 6, deadBall: "throwin", phase: "dead" });
    await streetAct(h.client, h.interaction, "street:m", { kind: "pass", pass: "long" });
    expect(h.state()).toMatchObject({ deadBall: "throwin", offensiveThisHalf: 0, pendingAction: null });
});

it("persists the expelled player's bot attack, sends its defense prompt, and resumes the saved duel", async () => {
    const h = harness({ possession: "npc", ballHolder: null, discipline: { b: { yellows: 0, sentOff: true } } });
    const random = jest.spyOn(Math, "random").mockReturnValue(0.9);
    try {
        await advanceFriendlyBots(h.client, "m");
        expect(h.state()).toMatchObject({
            pendingControllerId: "a",
            pendingSide: "home",
            pendingAction: { messageId: "attack", channelId: "channel", attackSample: 0.9 },
        });
        expect(h.send).toHaveBeenCalledTimes(1);
        expect(h.send.mock.calls[0][0].components[0].toJSON().components.map((c: { label: string }) => c.label)).toEqual([
            "Preparar desarme",
            "Preparar carrinho",
        ]);
        await advanceFriendlyBots(h.client, "m");
        expect(h.send).toHaveBeenCalledTimes(1);
        const resolved = await withActionRoll(0.4, 0, () => resolvePending(h.client, "m", "a", "desarme"));
        expect(resolved.ok).toBe(true);
        expect(h.state()).toMatchObject({ pendingAction: null, needsControl: true, possession: "npc", offensiveThisHalf: 1 });
        jest.advanceTimersByTime(15_000);
        await advanceFriendlyBots(h.client, "m");
        expect(h.state()).toMatchObject({ needsControl: false, offensiveThisHalf: 1 });
        expect(h.state().discipline?.b.sentOff).toBe(true);
        expect(h.state().npcRosters?.away).toHaveLength(6);
    } finally {
        random.mockRestore();
    }
});
it("persists a straight red after the real defense click and rejects further participation", async () => {
    const h = harness({ sector: 4 });
    await withActionRoll(0.9, 0, () => streetAct(h.client, h.interaction, "street:m", { kind: "pass", pass: "short" }));
    const lottery = jest.spyOn(Math, "random").mockReturnValue(0);
    try {
        const response = await withActionRoll(0, 0, () => resolvePending(h.client, "m", "b", "desarme"));
        expect(response.ok).toBe(true);
        expect(h.state()).toMatchObject({
            deadBall: null,
            possession: "human",
            pendingAction: null,
            discipline: { b: { yellows: 0, sentOff: true } },
        });
        expect(h.message.edit.mock.calls.at(-1)?.[0].components).toEqual([]);
        expect((await resolvePending(h.client, "m", "b", "desarme")).ok).toBe(false);
        const expelled = { ...h.interaction, user: { id: "b" } } as unknown as ChatInputCommandInteraction;
        await streetAct(h.client, expelled, "street:m", { kind: "pass", pass: "short" });
        expect(h.state().deadBall).toBeNull();
        expect(h.state().offensiveThisHalf).toBe(1);
    } finally {
        lottery.mockRestore();
    }
});

it("freezes the announced attack even if the human trains before the defense and after restart", async () => {
    let upgraded = false;
    jest.mocked(loadSheetView).mockImplementation(async (_client, id) => ({
        ...sheet(id),
        position: id === "a" ? "mc" : "zag",
        dice: emptyDice(id === "a" && upgraded ? 17 : 12),
    }));
    const h = harness();
    await withActionRoll(0.9, 0, () => streetAct(h.client, h.interaction, "street:m", { kind: "pass", pass: "short" }));
    expect(JSON.parse(JSON.stringify(h.state())).pendingAction.attacker.dice.passe).toBe(12);
    upgraded = true;
    const outcome = await withActionRoll(0.95, 0, () => resolvePending(h.client, "m", "b", "desarme"));
    expect(outcome.ok).toBe(true);
    expect(h.state().possession).toBe("npc");
});
it("rejects an action from another guild before touching the match", async () => {
    const h = harness({ guildId: "other" });
    await streetAct(h.client, h.interaction, "street:m", { kind: "pass", pass: "short" });
    expect(h.client.prisma.dreemyrp_street_matches.updateMany).not.toHaveBeenCalled();
    expect(h.state().pendingAction).toBeNull();
});
