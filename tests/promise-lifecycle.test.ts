import type { PrismaClient } from "@prisma/client";
import { getOrCreatePromiseRoll } from "../src/rp/promise";
import type { Tx } from "../src/economy/wallet";

function scenario(used = false, hasSheet = false) {
    let stored = { discordId: "player", roll: 11, used };
    const tx = {
        dreemyrp_promise_rolls: {
            upsert: jest.fn(async () => ({ ...stored })),
            update: jest.fn(async ({ data }: { data: Partial<typeof stored> }) => {
                stored = { ...stored, ...data };
                return { ...stored };
            }),
        },
        dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(hasSheet ? { uuid: "sheet" } : null) },
    };
    const transaction = jest.fn(async (operation: (tx: Tx) => Promise<unknown>) => operation(tx as unknown as Tx));
    return { tx, transaction, db: { $transaction: transaction } as unknown as PrismaClient };
}

describe("sorteio de Promessa por personagem", () => {
    it("mantém o resultado ao reabrir o cadastro sem consumir outra oportunidade", async () => {
        const s = scenario();
        await expect(getOrCreatePromiseRoll(s.db, "player", () => 0)).resolves.toMatchObject({ roll: 11, used: false });
        await expect(getOrCreatePromiseRoll(s.db, "player", () => 0.99)).resolves.toMatchObject({ roll: 11, used: false });
        expect(s.tx.dreemyrp_promise_rolls.update).not.toHaveBeenCalled();
    });

    it("não renova o sorteio de um personagem ativo", async () => {
        const s = scenario(true, true);
        await expect(getOrCreatePromiseRoll(s.db, "player", () => 0)).resolves.toMatchObject({ roll: 11, used: true });
        expect(s.tx.dreemyrp_promise_rolls.update).not.toHaveBeenCalled();
    });

    it("renova uma marca antiga de consumo sem ficha ativa e mantém o novo resultado nas tentativas seguintes", async () => {
        const s = scenario(true);
        await expect(getOrCreatePromiseRoll(s.db, "player", () => 0)).resolves.toMatchObject({ roll: 1, used: false });
        await expect(getOrCreatePromiseRoll(s.db, "player", () => 0.99)).resolves.toMatchObject({ roll: 1, used: false });
        expect(s.tx.dreemyrp_promise_rolls.update).toHaveBeenCalledTimes(1);
        expect(s.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
    });
});
