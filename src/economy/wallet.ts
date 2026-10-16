import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { STARTER_BALANCE } from "../config/clubEconomy";

export type Tx = Prisma.TransactionClient;

/** Retry apenas conflitos concorrentes; toda operação deve ser atômica e sem efeitos externos. */
export async function financialTransaction<T>(db: PrismaClient | Tx, operation: (tx: Tx) => Promise<T>, timeoutMs = 20_000): Promise<T> {
    if (!("$transaction" in db)) return operation(db);
    for (let attempt = 0; ; attempt++) {
        try {
            return await db.$transaction(operation, { isolationLevel: "Serializable", timeout: timeoutMs });
        } catch (error) {
            if (attempt < 3 && error instanceof Prisma.PrismaClientKnownRequestError && ["P2034", "P2002"].includes(error.code)) continue;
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
