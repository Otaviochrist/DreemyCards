import { respecSheet } from "../src/rp/sheetService";
import type DreemyClient from "../src/client";
import { applyTrainPoint } from "../src/rp/store";
import { emptyDice } from "../src/rp/types";
import type { dreemyrp_sheets } from "@prisma/client";

function harness(xp = 6, trained: string[] = [], promiseDiscounts = 0) {
    let current = { uuid: "s", xp, dice: emptyDice(), trained, promiseDiscounts } as unknown as dreemyrp_sheets;
    const tx = {
        dreemyrp_sheets: {
            findUnique: jest.fn(async () => structuredClone(current)),
            update: jest.fn(async ({ data }) => {
                current = {
                    ...current,
                    ...data,
                    xp: current.xp - data.xp.decrement,
                    promiseDiscounts: current.promiseDiscounts - (data.promiseDiscounts?.decrement ?? 0),
                };
                return current;
            }),
        },
    };
    const transaction = jest.fn(async (run) => run(tx));
    return { client: { prisma: { $transaction: transaction } } as unknown as DreemyClient, tx, transaction, current: () => current };
}
it("preserves XP earned since the panel was opened", async () => {
    const h = harness();
    const stale = { ...h.current(), xp: 5 };
    const result = await applyTrainPoint(h.client, stale, "passe", true);
    expect(result.ok).toBe(true);
    expect(h.current().xp).toBe(1);
    expect(h.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
});
it("rechecks current XP and maximum attributes inside the transaction", async () => {
    const h = harness(5);
    const stale = structuredClone(h.current());
    expect((await applyTrainPoint(h.client, stale, "passe", true)).ok).toBe(true);
    expect((await applyTrainPoint(h.client, stale, "chute", true)).ok).toBe(false);
    expect(h.tx.dreemyrp_sheets.update).toHaveBeenCalledTimes(1);
});
it("does not open a fourth slot from a stale panel", async () => {
    const h = harness(10, ["passe", "chute", "dominio"]);
    const stale = { ...h.current(), trained: [] };
    expect((await applyTrainPoint(h.client, stale, "correr", true)).ok).toBe(false);
    expect(h.tx.dreemyrp_sheets.update).not.toHaveBeenCalled();
});

it("charges 4 XP for each of three successful upgrades and returns to 5 XP", async () => {
    const h = harness(17, [], 3);
    for (let i = 0; i < 4; i++) expect((await applyTrainPoint(h.client, h.current(), "passe", true)).ok).toBe(true);
    expect(h.tx.dreemyrp_sheets.update.mock.calls.map(([call]) => call.data.xp.decrement)).toEqual([4, 4, 4, 5]);
    expect(h.current()).toMatchObject({ xp: 0, promiseDiscounts: 0 });
});

it("moves the three original faces on redistribution without refilling discounts or changing XP", async () => {
    const sheet = {
        uuid: "s",
        skillId: "muralha",
        position: "gk",
        respecs: 0,
        xp: 7,
        promiseFaces: ["passe", "passe", "passe"],
        promiseDiscounts: 1,
    };
    const update = jest.fn();
    const db = { dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(sheet), update } } as unknown as Parameters<
        typeof respecSheet
    >[0];
    await expect(respecSheet(db, "player", ["drible", "drible", "passe"], "s")).resolves.toEqual({ ok: true });
    const data = update.mock.calls[0][0].data;
    expect(data).toMatchObject({
        trained: ["defesaGk", "drible", "passe"],
        dice: { defesaGk: 13, drible: 14, passe: 13 },
        promiseFaces: ["drible", "drible", "passe"],
    });
    expect(data).not.toHaveProperty("xp");
    expect(data).not.toHaveProperty("promiseDiscounts");
});
