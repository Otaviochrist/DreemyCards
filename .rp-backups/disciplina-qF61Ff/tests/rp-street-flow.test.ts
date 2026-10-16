import type { ChatInputCommandInteraction } from "discord.js";
import type DreemyClient from "../src/client";
import { resolvePending, streetAct } from "../src/rp/streetPlay";
import { emptyDice, streetKickoffState, type SheetView, type StreetMatchState } from "../src/rp/types";
import { withActionRoll } from "../src/rp/rollRandom";
import { loadSheetView } from "../src/rp/play";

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
        deferred: true,
        replied: false,
        fetchReply: jest.fn().mockResolvedValue(message),
        editReply: jest.fn().mockResolvedValue(undefined),
    };
    const client = {
        channels: { fetch: jest.fn().mockResolvedValue({ messages: { fetch: jest.fn().mockResolvedValue(message) } }) },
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
        message,
        state: () => row.state as StreetMatchState,
    };
}
beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(loadSheetView).mockImplementation(async (_client, id) => sheet(id));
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
    const first = await withActionRoll(0, 0, async () => resolvePending(h.client, "m", "b", "desarme"));
    expect(first.ok).toBe(true);
    expect(h.state()).toMatchObject({ pendingAction: { action: { kind: "headerSave" } }, humanGoals: 0, offensiveThisHalf: 20 });
    expect(h.message.edit.mock.calls.at(-1)?.[0].components[0].toJSON().components[0].label).toContain("goleiro");
    const second = await withActionRoll(0, 0, async () => resolvePending(h.client, "m", "b", "desarme"));
    expect(second.ok).toBe(true);
    expect(h.state()).toMatchObject({ pendingAction: null, humanGoals: 1, phase: "ended", offensiveThisHalf: 21 });
    expect(h.message.edit.mock.calls.at(-1)?.[0].components).toEqual([]);
    expect((await resolvePending(h.client, "m", "b", "desarme")).ok).toBe(false);
});
it("asks the only opposing forward to defend a shot instead of resolving an NPC save", async () => {
    const h = harness({ sector: 7 });
    await withActionRoll(0.9, 0, async () => streetAct(h.client, h.interaction, "street:m", { kind: "shot", placed: false }));
    expect(h.state()).toMatchObject({ pendingControllerId: "b", humanGoals: 0, offensiveThisHalf: 0 });
    const defense = await withActionRoll(0, 0, async () => resolvePending(h.client, "m", "b", "desarme"));
    expect(defense.ok).toBe(true);
    expect(h.state()).toMatchObject({ humanGoals: 1, pendingControllerId: null });
});
it("leaves a pending lateral untouched when the attacker tries a long pass", async () => {
    const h = harness({ sector: 6, deadBall: "throwin", phase: "dead" });
    await streetAct(h.client, h.interaction, "street:m", { kind: "pass", pass: "long" });
    expect(h.state()).toMatchObject({ deadBall: "throwin", offensiveThisHalf: 0, pendingAction: null });
});
