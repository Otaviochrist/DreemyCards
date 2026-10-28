import type DreemyClient from "../src/client";
import type { ButtonInteraction, ChatInputCommandInteraction } from "discord.js";
import Amistoso, { handleStreetComponent } from "../src/commands/rp/amistosoCommand";
import { loadSheetView } from "../src/rp/play";
import { emptyDice, type SheetView, type StreetMatchState } from "../src/rp/types";
import { streetAct } from "../src/rp/streetPlay";
import { withActionRoll } from "../src/rp/rollRandom";
import { withSelectedActor } from "../src/rp/actorContext";
import { advanceFriendlyBots } from "../src/rp/streetRuntime";

jest.mock("../src/rp/play", () => ({ loadSheetView: jest.fn() }));
jest.mock("../src/rp/store", () => ({ getSheet: jest.fn(async () => ({ uuid: "s", discordId: "a" })) }));
const human: SheetView = { id: "s", discordId: "a", position: "mc", dice: emptyDice(17), fintas: 3, skillId: null, trained: [] };
it("starts a human versus automatic team without a Discord bot mention, preserving the lobby and normal actions", async () => {
    jest.useFakeTimers();
    const random = jest.spyOn(Math, "random").mockReturnValue(0.8);
    let row: Record<string, unknown> | null = null;
    const message = { id: "message", edit: jest.fn() };
    const client = {
        prisma: {
            $queryRaw: jest.fn(async () => [{ locked: 1 }]),
            dreemyrp_members: { findFirst: async () => null, findMany: async () => [] },
            dreemyrp_street_matches: {
                findMany: async () => [],
                findUnique: async () => row,
                create: async ({ data }: { data: Record<string, unknown> }) => {
                    row = { ...data, createdAt: new Date(), updatedAt: new Date(), status: "lobby", competitionFixtureId: null };
                    return row;
                },
                update: async ({ data }: { data: Record<string, unknown> }) => {
                    row = { ...row, ...data, updatedAt: new Date() };
                    return row;
                },
                updateMany: async ({ data }: { data: Record<string, unknown> }) => {
                    row = { ...row, ...data, updatedAt: new Date() };
                    return { count: 1 };
                },
            },
        },
        channels: { fetch: async () => ({ guildId: "g", isSendable: () => true, send: jest.fn(async () => message) }) },
    } as unknown as DreemyClient;
    const reply = jest.fn(async () => ({ resource: { message } }));
    const command = new Amistoso();
    // Required integer comes before the optional opponent, as required by Discord.
    expect(command.builder.toJSON().options!.map((o) => [o.name, "required" in o && o.required])).toEqual([
        ["constante", true],
        ["desafiado", false],
    ]);
    jest.mocked(loadSheetView).mockResolvedValue(human);
    try {
        await command.handleExecution(client, {
            user: { id: "a" },
            guildId: "g",
            channelId: "c",
            options: { getUser: () => null, getInteger: () => 3 },
            reply,
        } as unknown as ChatInputCommandInteraction);
        expect(row).toMatchObject({
            awayCaptain: "npc:away",
            state: { guildId: "g", opponentMode: "npc", ready: { home: false, away: true } },
        });
        const uuid = String(row!.uuid);
        const update = jest.fn();
        await handleStreetComponent(client, {
            isButton: () => true,
            isUserSelectMenu: () => false,
            customId: `street:ready:${uuid}:home`,
            user: { id: "a" },
            guildId: "g",
            channelId: "c",
            update,
        } as unknown as ButtonInteraction);
        const state = row!.state as StreetMatchState;
        expect(row!.status).toBe("live");
        expect(state.awayPlayers).toEqual([]);
        expect(state.narration!.modes).toEqual({ home: "manual", away: "automatic" });
        expect(state.playerSheets!.a.dice.passe).toBe(17);
        expect(state.npcRosters!.away).toHaveLength(7);
        const action = {
            user: { id: "a" },
            guildId: "g",
            channelId: "c",
            deferred: true,
            fetchReply: async () => message,
            editReply: jest.fn(),
        } as unknown as ChatInputCommandInteraction;
        // Minimum attack forces a turnover and the automatic side then takes its own action.
        await withSelectedActor({ matchId: uuid, userId: "a", characterId: "a", revision: 0, targetId: "npc:home:1" }, () =>
            withActionRoll(0, 0, () => streetAct(client, action, `street:${uuid}`, { kind: "pass", pass: "short" })),
        );
        expect((row!.state as StreetMatchState).possession).toBe("npc");
        await advanceFriendlyBots(client, uuid);
        expect((row!.state as StreetMatchState).lastBotActionAt).toBeDefined();
    } finally {
        random.mockRestore();
        jest.clearAllTimers();
        jest.useRealTimers();
    }
});
