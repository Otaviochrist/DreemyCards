import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { STARTER_BALANCE } from "../config/clubEconomy";
import { replayRandomSequence } from "../functions/randomSequence";

export type Tx = Prisma.TransactionClient;

export const TX_MAX_ATTEMPTS = 6;
const TX_BACKOFF_BASE_MS = 25;
const TX_BACKOFF_CAP_MS = 400;

/**
 * Conflito que vale repetir: serialização (P2034), chave única disputada (P2002) e deadlock do PostgreSQL (40P01),
 * que o Prisma entrega sem código próprio, só na mensagem (A-07, A-08).
 */
export function isRetryableTransactionError(error: unknown): boolean {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2034" || error.code === "P2002") return true;
        return error.code === "P2010" && JSON.stringify(error.meta ?? {}).includes("40P01");
    }
    if (error instanceof Prisma.PrismaClientUnknownRequestError) return /deadlock|40P01|could not serialize/i.test(error.message);
    return false;
}

/** Espera com jitter total: concorrentes que colidiram não voltam juntos. */
export function transactionBackoffMs(attempt: number, random: () => number = Math.random): number {
    return Math.floor(random() * Math.min(TX_BACKOFF_CAP_MS, TX_BACKOFF_BASE_MS * 2 ** attempt)) + 1;
}

/** Retry apenas conflitos concorrentes; toda operação deve ser atômica e sem efeitos externos. */
export async function financialTransaction<T>(db: PrismaClient | Tx, operation: (tx: Tx) => Promise<T>, timeoutMs = 20_000): Promise<T> {
    if (!("$transaction" in db)) return operation(db);
    const runAttempt = replayRandomSequence(() => db.$transaction(operation, { isolationLevel: "Serializable", timeout: timeoutMs }));
    for (let attempt = 0; ; attempt++) {
        try {
            return await runAttempt();
        } catch (error) {
            if (attempt < TX_MAX_ATTEMPTS - 1 && isRetryableTransactionError(error)) {
                await new Promise((resolve) => setTimeout(resolve, transactionBackoffMs(attempt)));
                continue;
            }
            throw error;
        }
    }
}

export async function ledger(
    tx: Tx,
    kind: string,
    account: string,
    amount: bigint,
    actorId?: string,
    details: Prisma.InputJsonValue = {},
    sourceKey: string = randomUUID(),
) {
    return tx.dreemyeconomy_ledger.create({ data: { sourceKey, kind, account, amount, actorId, details } });
}

export async function ensureWallet(tx: Tx, discordId: string) {
    const existing = await tx.dreemyeconomy_wallets.findUnique({ where: { discordId } });
    if (existing) return existing;
    const legacy = await tx.dreemycards_users.findUnique({ where: { id: discordId }, select: { money: true } });
    const wallet = await tx.dreemyeconomy_wallets.create({ data: { discordId, balance: STARTER_BALANCE, legacyMoney: legacy?.money } });
    await ledger(
        tx,
        "starter",
        `user:${discordId}`,
        STARTER_BALANCE,
        undefined,
        { legacyMoney: legacy?.money.toString() ?? null },
        `starter:${discordId}`,
    );
    return wallet;
}

export async function walletBalance(db: PrismaClient, discordId: string): Promise<bigint> {
    return financialTransaction(db, async (tx) => (await ensureWallet(tx, discordId)).balance);
}

export async function moveWallet(
    tx: Tx,
    discordId: string,
    amount: bigint,
    kind: string,
    actorId?: string,
    details: Prisma.InputJsonValue = {},
    sourceKey?: string,
) {
    const wallet = await ensureWallet(tx, discordId);
    if (wallet.balance + amount < 0n) throw new Error("Saldo insuficiente.");
    const updated = await tx.dreemyeconomy_wallets.update({ where: { discordId }, data: { balance: { increment: amount } } });
    await ledger(tx, kind, `user:${discordId}`, amount, actorId, details, sourceKey);
    return updated;
}

export async function initializeWallets(db: PrismaClient): Promise<void> {
    const [cards, sheets] = await Promise.all([
        db.dreemycards_users.findMany({ select: { id: true } }),
        db.dreemyrp_sheets.findMany({ select: { discordId: true } }),
    ]);
    for (const id of new Set([...cards.map((x) => x.id), ...sheets.map((x) => x.discordId)])) {
        await financialTransaction(db, (tx) => ensureWallet(tx, id));
    }
}
