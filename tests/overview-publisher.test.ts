import type DreemyClient from "../src/client";
import { publishOverview } from "../src/rp/overviewPublisher";
import { streetKickoffState } from "../src/rp/types";
import { overviewPayload } from "../src/rp/overviewUi";

jest.mock("../src/rp/overviewUi", () => ({
    overviewPayload: jest.fn(async () => ({ embeds: [], components: [] })),
    fillOverviewLabels: jest.fn(async () => undefined),
    overviewReference: jest.fn(() => "Ref. TEST"),
}));
function harness() {
    const state = streetKickoffState("m", "a", "b", ["a"], ["b"], 3);
    state.phase = "ended";
    state.overview!.ready = true;
    let row = { uuid: "m", channelId: "c", state, updatedAt: new Date(), status: "done" };
    const send = jest.fn(async () => ({ id: "overview-message" }));
    const findUnique = jest.fn(async () => structuredClone(row));
    const updateMany = jest.fn(async ({ where, data }: { where: { updatedAt: Date }; data: { state: typeof state } }) => {
        if (where.updatedAt.getTime() !== row.updatedAt.getTime()) return { count: 0 };
        row = { ...row, ...data, updatedAt: new Date(row.updatedAt.getTime() + 1) };
        return { count: 1 };
    });
    const client = {
        prisma: { dreemyrp_street_matches: { findUnique, updateMany } },
        channels: { fetch: jest.fn(async () => ({ isSendable: () => true, send })) },
    } as unknown as DreemyClient;
    return { client, send, current: () => row, updateMany };
}
beforeEach(() => jest.clearAllMocks());
it("claims atomically and posts only one overview across concurrent workers and repeated calls", async () => {
    const h = harness();
    const results = await Promise.all([publishOverview(h.client, "street", "m"), publishOverview(h.client, "street", "m")]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.send).toHaveBeenCalledWith(expect.objectContaining({ enforceNonce: true, nonce: expect.any(String) }));
    expect(h.current().state.overview).toMatchObject({ publication: "sent", messageId: "overview-message" });
    expect(await publishOverview(h.client, "street", "m")).toBe(false);
    expect(h.send).toHaveBeenCalledTimes(1);
});
it("does not publish while a period, duel or official settlement is pending", async () => {
    const h = harness();
    h.current().state.overview!.ready = false;
    expect(await publishOverview(h.client, "street", "m")).toBe(false);
    expect(overviewPayload).not.toHaveBeenCalled();
    h.current().state.overview!.ready = true;
    h.current().state.phase = "open";
    expect(await publishOverview(h.client, "street", "m")).toBe(false);
    expect(h.send).not.toHaveBeenCalled();
});
it("recovers an expired publication claim after a process restart", async () => {
    const h = harness();
    h.current().state.overview!.publicationClaim = { token: "old-process", at: Date.now() - 6 * 60_000 };
    expect(await publishOverview(h.client, "street", "m")).toBe(true);
    expect(h.current().state.overview!.publicationClaim).toBeUndefined();
});
it("persists retry backoff across process calls instead of losing a failed render/send", async () => {
    const h = harness();
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
    h.send.mockRejectedValueOnce(new Error("Discord temporariamente indisponível"));
    try {
        expect(await publishOverview(h.client, "street", "m")).toBe(false);
        expect(h.current().state.overview).toMatchObject({ publication: "pending", publicationAttempts: 1, publicationFailed: false });
        expect(h.current().state.overview!.publicationNextAt).toBeGreaterThan(Date.now());
        expect(await publishOverview(h.client, "street", "m")).toBe(false);
        expect(h.send).toHaveBeenCalledTimes(1);
        h.current().state.overview!.publicationNextAt = 0;
        expect(await publishOverview(h.client, "street", "m")).toBe(true);
        expect(h.send).toHaveBeenCalledTimes(2);
    } finally {
        log.mockRestore();
    }
});
it("keeps exhausted tasks for review rather than retrying forever", async () => {
    const h = harness();
    h.current().state.overview!.publicationAttempts = 7;
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
    h.send.mockRejectedValueOnce(new Error("Sem permissão"));
    try {
        expect(await publishOverview(h.client, "street", "m")).toBe(false);
        expect(h.current().state.overview!.publicationFailed).toBe(true);
        h.current().state.overview!.publicationNextAt = 0;
        expect(await publishOverview(h.client, "street", "m")).toBe(false);
        expect(h.send).toHaveBeenCalledTimes(1);
    } finally {
        log.mockRestore();
    }
});
it("reconciles a sent message after a crash without posting the recap again", async () => {
    const h = harness();
    h.current().state.overview!.publicationAttempts = 1;
    const { Collection } = jest.requireActual("discord.js") as typeof import("discord.js");
    const recent = new Collection([
        ["existing", { id: "existing", author: { id: "bot" }, embeds: [{ footer: { text: "Ref. TEST" } }], createdTimestamp: Date.now() }],
    ]);
    Object.assign(h.client, { user: { id: "bot" } });
    jest.mocked(h.client.channels.fetch).mockResolvedValue({
        isSendable: () => true,
        send: h.send,
        messages: { fetch: jest.fn(async () => recent) },
    } as never);
    expect(await publishOverview(h.client, "street", "m")).toBe(true);
    expect(h.send).not.toHaveBeenCalled();
    expect(h.current().state.overview!.messageId).toBe("existing");
});
