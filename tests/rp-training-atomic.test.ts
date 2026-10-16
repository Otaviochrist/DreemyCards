import type DreemyClient from "../src/client";
import { applyTrainPoint } from "../src/rp/store";
import { emptyDice } from "../src/rp/types";
import type { dreemyrp_sheets } from "@prisma/client";

function harness(xp = 6, trained: string[] = []) {
    let current = { uuid: "s", xp, dice: emptyDice(), trained } as unknown as dreemyrp_sheets;
    const tx = {
        dreemyrp_sheets: {
            findUnique: jest.fn(async () => structuredClone(current)),
            update: jest.fn(async ({ data }) => {
                current = { ...current, ...data, xp: current.xp - data.xp.decrement };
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
