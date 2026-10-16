import type DreemyClient from "../src/client";
import { publishOverview } from "../src/rp/overviewPublisher";
import { streetKickoffState } from "../src/rp/types";
import { overviewPayload } from "../src/rp/overviewUi";

jest.mock("../src/rp/overviewUi", () => ({ overviewPayload: jest.fn(async () => ({ embeds: [], components: [] })) }));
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
