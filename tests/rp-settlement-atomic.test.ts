import type DreemyClient from "../src/client";
import { settleLegacyMatch, settleScheduledStreet } from "../src/rp/settlement";
import { kickoffState, streetKickoffState, type MatchState, type StreetMatchState } from "../src/rp/types";

type Sheet = { uuid: string; discordId: string; xp: number; injuryGames: number; officialStreak: number; skillId: null };
function setup(street = true) {
    const state: MatchState | StreetMatchState = street ? streetKickoffState("f", "a", "", ["a"], [], 3) : kickoffState("f", 3);
    state.phase = "ended";
    state.endedReason = "fulltime";
    if (street) (state as StreetMatchState).clubFixture = { fixtureId: "f", clubId: "club", resting: ["rest"], reward: true };
    let db = {
        street: { uuid: "m", status: "done", state },
        legacy: { uuid: "l", fixtureId: "f", clubId: "club", state },
        fixture: { uuid: "f", status: "live", competition: "Liga" },
        sheets: [
            { uuid: "s", discordId: "a", xp: 6, injuryGames: 0, officialStreak: 0, skillId: null },
            { uuid: "r", discordId: "rest", xp: 3, injuryGames: 2, officialStreak: 0, skillId: null },
        ] as Sheet[],
        receipts: [] as string[],
    };
    let fail = false;
    const transaction = jest.fn(async (run: (tx: unknown) => Promise<unknown>) => {
        const next = structuredClone(db);
        const tx = {
            dreemyrp_street_matches: {
                findUnique: async () => next.street,
                update: async ({ data }: { data: Partial<typeof next.street> }) => {
                    Object.assign(next.street, data);
                    return next.street;
                },
            },
            dreemyrp_lives: {
                findUnique: async () => next.legacy,
                update: async ({ data }: { data: Partial<typeof next.legacy> }) => {
                    Object.assign(next.legacy, data);
                    return next.legacy;
                },
            },
            dreemyrp_fixtures: {
                findUnique: async () => next.fixture,
                update: async ({ data }: { data: Partial<typeof next.fixture> }) => {
                    if (fail) throw new Error("Simulated interruption");
                    Object.assign(next.fixture, data);
                    return next.fixture;
                },
            },
            dreemyrp_members: { findMany: async () => [{ discordId: "a" }, { discordId: "rest" }] },
            dreemyrp_sheets: {
                findUnique: async ({ where }: { where: { discordId: string } }) => next.sheets.find((s) => s.discordId === where.discordId),
                findMany: async () => next.sheets,
                update: async ({
                    where,
                    data,
                }: {
                    where: { uuid: string };
                    data: {
                        xp?: { increment: number };
                        injuryGames: number | { increment: number };
                        officialStreak: number | { increment: number };
                    };
                }) => {
                    const s = next.sheets.find((s) => s.uuid === where.uuid)!;
                    if (data.xp) s.xp += data.xp.increment;
                    s.injuryGames = typeof data.injuryGames === "number" ? data.injuryGames : s.injuryGames + data.injuryGames.increment;
                    s.officialStreak =
                        typeof data.officialStreak === "number" ? data.officialStreak : s.officialStreak + data.officialStreak.increment;
                    return s;
                },
            },
            dreemyeconomy_ledger: {
                findUnique: async ({ where }: { where: { sourceKey: string } }) =>
                    next.receipts.includes(where.sourceKey) ? { sourceKey: where.sourceKey } : null,
                create: async ({ data }: { data: { sourceKey: string } }) => {
                    if (next.receipts.includes(data.sourceKey)) throw new Error("Duplicate receipt");
                    next.receipts.push(data.sourceKey);
                    return data;
                },
            },
        };
        const result = await run(tx);
        db = next;
        return result;
    });
    return {
        client: { prisma: { $transaction: transaction } } as unknown as DreemyClient,
        current: () => db,
        transaction,
        fail: (value: boolean) => {
            fail = value;
        },
    };
}
it("awards only participants, recovers injured reserves once and preserves XP earned before settlement", async () => {
    const h = setup();
    const random = jest.spyOn(Math, "random").mockReturnValue(0.9);
    try {
        await settleScheduledStreet(h.client, "m");
        await settleScheduledStreet(h.client, "m");
        expect(h.current().sheets.map((s) => [s.xp, s.injuryGames])).toEqual([
            [7, 0],
            [3, 1],
        ]);
        expect(h.current().receipts).toHaveLength(2);
        expect(h.current().street.state.overview!.ready).toBe(true);
        expect(h.current().legacy.state.overview!.ready).toBe(false);
        expect(h.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
    } finally {
        random.mockRestore();
    }
});
it("rolls back every effect if interrupted and recovers without duplicate payment", async () => {
    const h = setup();
    h.fail(true);
    await expect(settleScheduledStreet(h.client, "m")).rejects.toThrow("interruption");
    expect(h.current().sheets[0].xp).toBe(6);
    expect(h.current().receipts).toHaveLength(0);
    h.fail(false);
    await settleScheduledStreet(h.client, "m");
    await settleScheduledStreet(h.client, "m");
    expect(h.current().sheets[0].xp).toBe(7);
    expect(h.current().receipts).toHaveLength(2);
});
it.each(["wo", "cancelled"] as const)("never rewards a match ended by %s", async (reason) => {
    const h = setup();
    h.current().street.state.endedReason = reason;
    await settleScheduledStreet(h.client, "m");
    expect(h.current().sheets[0].xp).toBe(6);
    expect(h.current().receipts).toHaveLength(0);
    expect(h.current().fixture.status).toBe(reason);
});
it("does not regrant rewards from historical games completed before the update", async () => {
    const h = setup(false);
    h.current().fixture.status = "done";
    await settleLegacyMatch(h.client, "l");
    expect(h.current().sheets[0].xp).toBe(6);
    expect(h.current().receipts).toHaveLength(0);
    expect(h.current().legacy.state.legacySettlement?.completed).toBe(true);
});
it("settles a pending old engine match only once", async () => {
    const random = jest.spyOn(Math, "random").mockReturnValue(0.99);
    const h = setup(false);
    try {
        await settleLegacyMatch(h.client, "l");
        await settleLegacyMatch(h.client, "l");
        expect(h.current().sheets.map((s) => [s.xp, s.injuryGames])).toEqual([
            [7, 0],
            [3, 1],
        ]);
        expect(h.current().receipts).toHaveLength(2);
    } finally {
        random.mockRestore();
    }
});
