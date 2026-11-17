import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { Collection } from "discord.js";
import type DreemyClient from "../src/client";
import { recordAction } from "../src/rp/matchOverview";
import { goalPayload, goalReference, goalAttachmentName } from "../src/rp/goalUi";
import { publishGoal } from "../src/rp/goalPublisher";
import { rollStateFingerprint } from "../src/rp/rollFlow";
import { emptyDice, streetKickoffState, type SheetView, type MatchEvent } from "../src/rp/types";

const sheet: SheetView = {
    id: "a",
    discordId: "851423710350409759",
    position: "ca",
    dice: emptyDice(),
    fintas: 3,
    skillId: null,
    trained: [],
};
function scored() {
    const initial = { ...streetKickoffState("m", sheet.discordId, "b", [sheet.discordId], ["b"], 3), deadBall: null };
    return recordAction(
        initial,
        { ...initial, humanGoals: 1, deadBall: "kickoff", possession: "npc" },
        sheet,
        { kind: "shot", placed: false },
        null,
        { onTarget: true },
    );
}
function harness() {
    let row = { uuid: "m", channelId: "c", state: scored(), updatedAt: new Date() };
    row.state.overview!.events[0].goalNotification!.nextAt = 0;
    const send = jest.fn(async () => ({ id: "celebration" }));
    const channel = { isSendable: () => true, send, messages: { fetch: jest.fn(async () => new Collection<string, never>()) } };
    const model = {
        findUnique: jest.fn(async () => structuredClone(row)),
        updateMany: jest.fn(async ({ where, data }: { where: { updatedAt: Date }; data: { state: typeof row.state } }) => {
            if (where.updatedAt.getTime() !== row.updatedAt.getTime()) return { count: 0 };
            row = { ...row, state: structuredClone(data.state), updatedAt: new Date(row.updatedAt.getTime() + 1) };
            return { count: 1 };
        }),
    };
    const client = {
        user: { id: "bot" },
        prisma: { dreemyrp_street_matches: model },
        channels: { fetch: jest.fn(async () => channel) },
    } as unknown as DreemyClient;
    return { client, send, channel, current: () => row };
}
it("queues only confirmed goals with their score snapshot in canonical coordinates", () => {
    const state = scored(),
        event = state.overview!.events[0];
    expect(event).toMatchObject({ kind: "goal", goalScore: { home: 1, away: 0 }, goalNotification: { status: "pending" } });
    expect(state.overview!.goalNotificationsPending).toBe(true);
    const initial = { ...streetKickoffState("m", "a", "b", ["a"], ["b"], 3), deadBall: null, overviewSide: "away" as const };
    const away = recordAction(initial, { ...initial, humanGoals: 1 }, sheet, { kind: "shot", placed: false }, null, { onTarget: true });
    expect(away.overview!.events[0].goalScore).toEqual({ home: 0, away: 1 });
    const missed = recordAction(initial, initial, sheet, { kind: "shot", placed: false }, null);
    expect(missed.overview!.events).toHaveLength(0);
});
it("builds quoted italic text, an optional assist, two crests/score hero and the chosen banner", async () => {
    const state = scored(),
        event = state.overview!.events[0];
    state.overviewContext = { guildId: "g", channelId: "c", homeName: "Flamengo", awayName: "Palmeiras" };
    event.assistId = "661019100893544460";
    const payload = await goalPayload(state, event, "ref");
    expect(payload.embeds).toHaveLength(2);
    expect(payload.embeds[0].data.image?.url).toBe(`attachment://${goalAttachmentName("ref")}`);
    expect(payload.embeds[1].data.description).toContain("> *⚽ GOLLLLLLLLLL DO FLAMENGO!*");
    expect(payload.embeds[1].data.description).toContain("> *🎯 Assistência: <@661019100893544460>*");
    expect(payload.embeds[1].data.image?.url).toBe("attachment://gol.png");
    expect(payload.allowedMentions.parse).toEqual([]);
    delete event.assistId;
    expect((await goalPayload(state, event, "ref")).embeds[1].data.description).not.toContain("Assistência");
});
it("publishes once across concurrent calls and does not celebrate historical unqueued goals", async () => {
    const h = harness();
    const result = await Promise.all([publishGoal(h.client, "street", "m"), publishGoal(h.client, "street", "m")]);
    expect(result.filter(Boolean)).toHaveLength(1);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.current().state.overview!.events[0].goalNotification).toMatchObject({ status: "sent", messageId: "celebration" });
    expect(await publishGoal(h.client, "street", "m")).toBe(false);
    delete h.current().state.overview!.events[0].goalNotification;
    expect(await publishGoal(h.client, "street", "m")).toBe(false);
});
it("keeps prepared action fingerprints stable when only celebration delivery changes", () => {
    const state = scored(),
        before = rollStateFingerprint(state);
    state.overview!.goalNotificationsPending = false;
    state.overview!.events[0].goalNotification!.claim = { token: "delivery", at: Date.now() };
    expect(rollStateFingerprint(state)).toBe(before);
    state.sector++;
    expect(rollStateFingerprint(state)).not.toBe(before);
});
it("retries persisted failures after restart without replacing the original goal score", async () => {
    const h = harness(),
        log = jest.spyOn(console, "error").mockImplementation(() => undefined);
    h.send.mockRejectedValueOnce(new Error("temporary"));
    try {
        expect(await publishGoal(h.client, "street", "m")).toBe(false);
        const note = h.current().state.overview!.events[0].goalNotification!;
        expect(note).toMatchObject({ status: "pending", attempts: 1 });
        expect(note.claim).toBeUndefined();
        h.current().state.humanGoals = 3;
        note.nextAt = 0;
        expect(await publishGoal(h.client, "street", "m")).toBe(true);
        expect(h.current().state.overview!.events[0].goalScore).toEqual({ home: 1, away: 0 });
    } finally {
        log.mockRestore();
    }
});
it("recovers a sent message before retrying upload when delivery confirmation was lost", async () => {
    const h = harness(),
        event = h.current().state.overview!.events[0];
    event.goalNotification!.attempts = 1;
    const ref = goalReference("street:m", event);
    const recent = new Collection([
        [
            "existing",
            {
                id: "existing",
                author: { id: "bot" },
                attachments: new Collection([["hero", { name: goalAttachmentName(ref) }]]),
                createdTimestamp: Date.now(),
            },
        ],
    ]);
    h.channel.messages.fetch.mockResolvedValue(recent as never);
    expect(await publishGoal(h.client, "street", "m")).toBe(true);
    expect(h.send).not.toHaveBeenCalled();
    expect(h.current().state.overview!.events[0].goalNotification!.messageId).toBe("existing");
});
it("old, non-goal events cannot be rendered as a confirmed goal", async () => {
    const state = scored();
    await expect(goalPayload(state, { ...state.overview!.events[0], kind: "yellow" } as MatchEvent, "ref")).rejects.toThrow(
        "Gol sem placar confirmado",
    );
});
it("does not roll back a later play while marking the goal notification as sent", async () => {
    const h = harness();
    h.send.mockImplementationOnce(async () => {
        h.current().state.npcGoals = 2;
        h.current().state.sector = 5;
        h.current().updatedAt = new Date(h.current().updatedAt.getTime() + 1);
        return { id: "celebration" };
    });
    expect(await publishGoal(h.client, "street", "m")).toBe(true);
    expect(h.current().state).toMatchObject({ npcGoals: 2, sector: 5 });
    expect(h.current().state.overview!.events[0].goalNotification!.status).toBe("sent");
});
it("publishes queued goals in order with a distinct delivery key for each goal", async () => {
    const h = harness();
    const second = structuredClone(h.current().state.overview!.events[0]);
    second.seq = 2;
    second.goalScore = { home: 2, away: 0 };
    h.current().state.overview!.events.push(second);
    expect(await publishGoal(h.client, "street", "m")).toBe(true);
    expect(h.current().state.overview!.goalNotificationsPending).toBe(true);
    expect(await publishGoal(h.client, "street", "m")).toBe(true);
    expect(h.current().state.overview!.goalNotificationsPending).toBe(false);
    expect(h.send).toHaveBeenCalledTimes(2);
    const calls = h.send.mock.calls as unknown as [{ nonce: string }][];
    expect(calls[0][0].nonce).not.toBe(calls[1][0].nonce);
});

/** Métodos do canvas ficam no protótipo nativo; espiar ali alcança o canvas criado dentro de `goalPayload`. */
const canvasPrototype: Canvas = Object.getPrototypeOf(createCanvas(1, 1));

it("attaches the score hero as a 1200x220 PNG named after the goal reference", async () => {
    const state = scored();
    const payload = await goalPayload(state, state.overview!.events[0], "ref");
    expect(payload.files).toHaveLength(2);
    expect(payload.files[0].name).toBe(goalAttachmentName("ref"));
    expect(payload.files[1].name).toBe("gol.png");
    const hero = payload.files[0].attachment;
    if (!Buffer.isBuffer(hero)) throw new Error("A imagem do placar do gol deveria ser um Buffer.");
    expect(hero.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const image = await loadImage(hero);
    expect([image.width, image.height]).toEqual([1200, 220]);
});
it("encodes the score hero asynchronously and never with the synchronous toBuffer", async () => {
    const state = scored();
    const toBuffer = jest.spyOn(canvasPrototype, "toBuffer"),
        encode = jest.spyOn(canvasPrototype, "encode");
    try {
        await goalPayload(state, state.overview!.events[0], "ref");
        expect(toBuffer).not.toHaveBeenCalled();
        expect(encode).toHaveBeenCalledTimes(1);
        expect(encode).toHaveBeenCalledWith("png");
    } finally {
        toBuffer.mockRestore();
        encode.mockRestore();
    }
});
it("keeps the goal queued when encoding the score hero fails and delivers it on the next attempt", async () => {
    const h = harness(),
        log = jest.spyOn(console, "error").mockImplementation(() => undefined),
        encode = jest.spyOn(canvasPrototype, "encode").mockRejectedValueOnce(new Error("encode falhou"));
    try {
        expect(await publishGoal(h.client, "street", "m")).toBe(false);
        expect(h.send).not.toHaveBeenCalled();
        const note = h.current().state.overview!.events[0].goalNotification!;
        expect(note).toMatchObject({ status: "pending", attempts: 1, error: "encode falhou" });
        expect(note.claim).toBeUndefined();
        expect(note.messageId).toBeUndefined();
        expect(h.current().state.overview!.goalNotificationsPending).toBe(true);
        note.nextAt = 0;
        expect(await publishGoal(h.client, "street", "m")).toBe(true);
        expect(h.send).toHaveBeenCalledTimes(1);
        expect(h.current().state.overview!.events[0].goalNotification).toMatchObject({ status: "sent", messageId: "celebration" });
    } finally {
        encode.mockRestore();
        log.mockRestore();
    }
});
