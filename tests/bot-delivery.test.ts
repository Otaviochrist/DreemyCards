import * as botEngine from "../src/rp/streetBots";
import { Collection } from "discord.js";
import type DreemyClient from "../src/client";
import { advanceFriendlyBots } from "../src/rp/streetRuntime";
import { publishBotDelivery, botDeliveryReference } from "../src/rp/botDelivery";
import { resolvePending } from "../src/rp/streetPlay";
import { pendingAge, streetPendingExpired } from "../src/rp/streetEngine";
import { gameFingerprint } from "../src/rp/stateRevision";
import { newNarration } from "../src/rp/narration";
import { withStreetBots } from "../src/rp/streetRoster";
import { emptyDice, streetKickoffState, type SheetView, type StreetMatchState } from "../src/rp/types";

function setup() {
    const human: SheetView = { id: "h", discordId: "h", position: "mc", dice: emptyDice(), skillId: null, fintas: 3, trained: [] };
    const state = withStreetBots(streetKickoffState("m", "h", "npc:away", ["h"], [], 0), [human]);
    Object.assign(state, { possession: "npc", playerSheets: { h: human }, narration: newNarration(["h"], []) });
    let row = { uuid: "m", channelId: "c", state, status: "live", competitionFixtureId: null, updatedAt: new Date(1) };
    const send = jest.fn(async () => ({ id: "attack" }));
    const channel = { isSendable: () => true, send, messages: { fetch: jest.fn(async () => new Collection<string, never>()) } };
    const model = {
        findUnique: jest.fn(async () => structuredClone(row)),
        updateMany: jest.fn(
            async ({
                where,
                data,
            }: {
                where: { updatedAt: Date; status?: string };
                data: { state?: StreetMatchState; status?: string };
            }) => {
                if (where.updatedAt.getTime() !== row.updatedAt.getTime() || (where.status && where.status !== row.status))
                    return { count: 0 };
                row = { ...row, ...structuredClone(data), updatedAt: new Date(row.updatedAt.getTime() + 1) };
                return { count: 1 };
            },
        ),
    };
    const client = {
        user: { id: "bot" },
        prisma: { dreemyrp_street_matches: model },
        channels: { fetch: async () => channel },
    } as unknown as DreemyClient;
    return {
        client,
        send,
        channel,
        model,
        current: () => row,
        restart: () => {
            row = JSON.parse(JSON.stringify(row));
            row.updatedAt = new Date(row.updatedAt);
        },
    };
}
beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(1_000_000);
});
afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
});
it("recupera ataque não entregue após reinício sem rolar o motor novamente", async () => {
    const engine = jest.spyOn(botEngine, "advanceBotAction");
    const h = setup();
    jest.spyOn(Math, "random").mockReturnValue(0.8);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    h.send.mockRejectedValueOnce(new Error("network"));
    await advanceFriendlyBots(h.client, "m");
    const pending = structuredClone(h.current().state.pendingAction),
        originalTime = h.current().state.pendingSince;
    expect(h.current().state.botDelivery).toMatchObject({ status: "pending", attempts: 1 });
    expect(h.current().state.pendingAction!.messageId).toBeUndefined();
    jest.setSystemTime(Date.now() + 600000);
    h.restart();
    expect(pendingAge(h.current().state)).toBe(0);
    expect(streetPendingExpired(h.current().state)).toBe(false);
    const early = await resolvePending(h.client, "m", "h", "desarme");
    expect(early).toMatchObject({ ok: false });
    expect(!early.ok && early.error).toContain("entregue");
    await advanceFriendlyBots(h.client, "m");
    expect(h.send).toHaveBeenCalledTimes(2);
    expect(h.current().state.pendingAction!.attackSample).toBe(pending!.attackSample);
    expect(h.current().state.pendingAction!.attacker).toEqual(pending!.attacker);
    expect(h.current().state.botDelivery!.status).toBe("sent");
    expect(h.current().state.pendingAction).toMatchObject({ messageId: "attack", channelId: "c" });
    expect(h.current().state.pendingSince).toBeGreaterThan(originalTime!);
    expect(pendingAge(h.current().state)).toBe(0);
    expect(streetPendingExpired(h.current().state, Date.now() + 180000)).toBe(true);
    await advanceFriendlyBots(h.client, "m");
    expect(h.send).toHaveBeenCalledTimes(2);
    expect(engine).toHaveBeenCalledTimes(1);
});
it("reconcilia envio confirmado no Discord mas não confirmado no banco", async () => {
    const h = setup();
    jest.spyOn(Math, "random").mockReturnValue(0.8);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    h.send.mockRejectedValueOnce(new Error("unknown"));
    await advanceFriendlyBots(h.client, "m");
    const d = h.current().state.botDelivery!;
    d.nextAt = 0;
    const recent = new Collection([
        [
            "existing",
            {
                id: "existing",
                author: { id: "bot" },
                createdTimestamp: Date.now(),
                embeds: [{ footer: { text: botDeliveryReference(d.id) } }],
            },
        ],
    ]);
    h.channel.messages.fetch.mockResolvedValueOnce(recent as never);
    expect(await publishBotDelivery(h.client, "m")).toBe(true);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.current().state.pendingAction!.messageId).toBe("existing");
});
it("reserva impede dois workers de enviar o mesmo ataque", async () => {
    const h = setup();
    jest.spyOn(Math, "random").mockReturnValue(0.8);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    h.send.mockRejectedValueOnce(new Error("network"));
    await advanceFriendlyBots(h.client, "m");
    h.current().state.botDelivery!.nextAt = 0;
    const result = await Promise.all([publishBotDelivery(h.client, "m"), publishBotDelivery(h.client, "m")]);
    expect(result.filter(Boolean)).toHaveLength(1);
    expect(h.send).toHaveBeenCalledTimes(2);
});
it("entrega preserva atualizações de jogo ocorridas durante o envio", async () => {
    const h = setup();
    jest.spyOn(Math, "random").mockReturnValue(0.8);
    h.send.mockImplementationOnce(async () => {
        h.current().state.keeperAngle = { side: "human", modifier: 1 };
        h.current().updatedAt = new Date(h.current().updatedAt.getTime() + 1);
        return { id: "attack" };
    });
    await advanceFriendlyBots(h.client, "m");
    expect(h.current().state.keeperAngle).toEqual({ side: "human", modifier: 1 });
    expect(h.current().state.botDelivery!.status).toBe("sent");
});
it("metadados de transporte não mudam a revisão do jogo nem vencem o relógio de defesa", async () => {
    const h = setup();
    jest.spyOn(Math, "random").mockReturnValue(0.8);
    await advanceFriendlyBots(h.client, "m");
    const before = gameFingerprint(h.current().state);
    h.current().state.botDelivery!.error = "telemetry";
    expect(gameFingerprint(h.current().state)).toBe(before);
});

it("recupera anúncio final pendente depois de a partida terminar", async () => {
    const h = setup();
    const engine = jest.spyOn(botEngine, "advanceBotAction");
    h.current().status = "done";
    h.current().state.phase = "ended";
    h.current().state.botDelivery = {
        id: "final",
        text: "Fim da partida",
        status: "pending",
        createdAt: Date.now(),
        nextAt: 0,
        attempts: 0,
    };
    await advanceFriendlyBots(h.client, "m");
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.current().state.botDelivery?.status).toBe("sent");
    expect(h.current().state.phase).toBe("ended");
    expect(engine).not.toHaveBeenCalled();
});
