import { Prisma, type PrismaClient } from "@prisma/client";
import { financialTransaction, isRetryableTransactionError, TX_MAX_ATTEMPTS, transactionBackoffMs } from "../src/economy/wallet";

const known = (code: string, meta?: Record<string, unknown>) =>
    new Prisma.PrismaClientKnownRequestError("falha", { code, clientVersion: "6.12.0", meta });
const deadlock = new Prisma.PrismaClientUnknownRequestError("ERROR: deadlock detected (40P01)", { clientVersion: "6.12.0" });

function dbFailing(errors: unknown[]) {
    const calls = jest.fn();
    const db = {
        $transaction: async (op: (tx: unknown) => Promise<unknown>) => {
            calls();
            const next = errors.shift();
            if (next) throw next;
            return op({});
        },
    } as unknown as PrismaClient;
    return { db, calls };
}

describe("repetição de transação em conflito (A-07, A-08)", () => {
    beforeEach(() => jest.spyOn(global, "setTimeout").mockImplementation(((fn: () => void) => (fn(), 0 as never)) as never));
    afterEach(() => jest.restoreAllMocks());

    it("recognises serialization, unique, and deadlock errors, and nothing else", () => {
        expect(isRetryableTransactionError(known("P2034"))).toBe(true);
        expect(isRetryableTransactionError(known("P2002"))).toBe(true);
        expect(isRetryableTransactionError(known("P2010", { code: "40P01" }))).toBe(true);
        expect(isRetryableTransactionError(deadlock)).toBe(true);
        expect(isRetryableTransactionError(known("P2028"))).toBe(false);
        expect(isRetryableTransactionError(new Error("deadlock"))).toBe(false);
    });

    it("retries a deadlock without Prisma code and then succeeds", async () => {
        const { db, calls } = dbFailing([deadlock, known("P2034"), known("P2034"), known("P2034"), known("P2034")]);
        await expect(financialTransaction(db, async () => "ok")).resolves.toBe("ok");
        expect(calls).toHaveBeenCalledTimes(TX_MAX_ATTEMPTS);
    });

    it("gives up after the attempt limit and rethrows the conflict", async () => {
        const errors = Array.from({ length: TX_MAX_ATTEMPTS + 2 }, () => known("P2034"));
        const { db, calls } = dbFailing(errors);
        await expect(financialTransaction(db, async () => "ok")).rejects.toMatchObject({ code: "P2034" });
        expect(calls).toHaveBeenCalledTimes(TX_MAX_ATTEMPTS);
    });

    it("does not retry a rule error", async () => {
        const { db, calls } = dbFailing([new Error("Saldo insuficiente.")]);
        await expect(financialTransaction(db, async () => "ok")).rejects.toThrow("Saldo insuficiente.");
        expect(calls).toHaveBeenCalledTimes(1);
    });

    it("spreads the wait with jitter and caps it", () => {
        expect(transactionBackoffMs(0, () => 0)).toBe(1);
        expect(transactionBackoffMs(0, () => 0.999)).toBeLessThanOrEqual(25);
        expect(transactionBackoffMs(10, () => 0.999)).toBeLessThanOrEqual(400);
        expect(new Set([0.1, 0.5, 0.9].map((r) => transactionBackoffMs(3, () => r))).size).toBe(3);
    });
});
