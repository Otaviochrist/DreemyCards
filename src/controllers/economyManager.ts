import { ensureWallet, financialTransaction, moveWallet, type Tx } from "../economy/wallet";
import DreemyClient from "../client";
import { PrismaClientKnownRequestError, type InputJsonValue } from "@prisma/client/runtime/library";
import type { CooldownField } from "../config/economy";
import { removePlayerFromLineup } from "./formationController";

/** Erro devolvido pelo Postgres quando uma transação Serializable é abortada por conflito. */
function isSerializationFailure(error: unknown): boolean {
    return error instanceof PrismaClientKnownRequestError && error.code === "P2034";
}

/** Tira o jogador vendido da escalação (cópia congelada em `jogadores`). */
export function clearPlayerFromLineup(jogadores: unknown, playerId: string): InputJsonValue {
    return removePlayerFromLineup(jogadores, playerId) as InputJsonValue;
}

export type EconomyFailure = "not_found" | "insufficient_funds" | "already_owned" | "not_owned" | "conflict";

export type EconomyResult = { ok: true } | { ok: false; reason: EconomyFailure };

export async function buyPlayer(client: DreemyClient, userId: string, playerId: string, price: number): Promise<EconomyResult> {
    try {
        return await financialTransaction(client.prisma, async (tx) => {
            const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
            if (!user) return { ok: false, reason: "not_found" } as const;
            if (user.elenco.includes(playerId)) return { ok: false, reason: "already_owned" } as const;
            if ((await ensureWallet(tx, userId)).balance < BigInt(price)) return { ok: false, reason: "insufficient_funds" } as const;
            await tx.dreemycards_users.update({
                where: { id: userId },
                data: { elenco: { push: playerId } },
            });
            await moveWallet(tx, userId, -BigInt(price), "card.buy", userId, { playerId });
            return { ok: true } as const;
        });
    } catch (error) {
        if (isSerializationFailure(error)) return { ok: false, reason: "conflict" } as const;
        throw error;
    }
}

export async function sellPlayer(client: DreemyClient, userId: string, playerId: string, price: number): Promise<EconomyResult> {
    try {
        return await financialTransaction(client.prisma, async (tx) => {
            const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
            if (!user) return { ok: false, reason: "not_found" } as const;
            const index = user.elenco.indexOf(playerId);
            if (index === -1) return { ok: false, reason: "not_owned" } as const;

            const elenco = [...user.elenco];
            elenco.splice(index, 1);
            const jogadores = clearPlayerFromLineup(user.jogadores, playerId);
            await tx.dreemycards_users.update({
                where: { id: userId },
                data: { elenco, jogadores },
            });
            await moveWallet(tx, userId, BigInt(price), "card.sell", userId, { playerId });
            return { ok: true } as const;
        });
    } catch (error) {
        if (isSerializationFailure(error)) return { ok: false, reason: "conflict" } as const;
        throw error;
    }
}

export type AwardedCard = { id: string; resaleValue: number };
export type AwardResult = { duplicates: Set<string> };
export type CardAwardResult =
    | { ok: true; duplicates: Set<string> }
    | { ok: false; reason: "not_found" | "insufficient_funds" | "cooldown" | "conflict"; availableAt?: bigint };

type CardCooldown = { field: CooldownField; durationMs: number };

async function awardCardsInTransaction(
    tx: Tx,
    userId: string,
    cards: AwardedCard[],
    price: number,
    cooldown?: CardCooldown,
): Promise<CardAwardResult> {
    const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
    if (!user) return { ok: false, reason: "not_found" };

    const now = BigInt(Date.now());
    if (cooldown && user[cooldown.field] > now) {
        return { ok: false, reason: "cooldown", availableAt: user[cooldown.field] };
    }
    if ((await ensureWallet(tx, userId)).balance < BigInt(price)) return { ok: false, reason: "insufficient_funds" };

    const elenco = [...user.elenco];
    const duplicates = new Set<string>();
    let resaleTotal = 0n;
    for (const card of cards) {
        if (elenco.includes(card.id)) {
            duplicates.add(card.id);
            resaleTotal += BigInt(card.resaleValue);
        } else {
            elenco.push(card.id);
        }
    }

    await tx.dreemycards_users.update({
        where: { id: userId },
        data: { elenco, ...(cooldown ? { [cooldown.field]: now + BigInt(cooldown.durationMs) } : {}) },
    });
    if (price) await moveWallet(tx, userId, -BigInt(price), "pack.buy", userId);
    if (resaleTotal) await moveWallet(tx, userId, resaleTotal, "card.duplicates", userId);
    return { ok: true, duplicates };
}

/** Entrega cartas, cobra o pack e, quando houver, reserva o cooldown na mesma transação. */
export async function awardCardsWithStatus(
    client: DreemyClient,
    userId: string,
    cards: AwardedCard[],
    price = 0,
    cooldown?: CardCooldown,
): Promise<CardAwardResult> {
    try {
        return await financialTransaction(client.prisma, (tx) => awardCardsInTransaction(tx, userId, cards, price, cooldown));
    } catch (error) {
        if (isSerializationFailure(error)) return { ok: false, reason: "conflict" };
        throw error;
    }
}

/**
 * Adiciona as cartas ao elenco numa única transação. Repetidas (já no elenco ou
 * repetidas no próprio lote) viram dinheiro pelo valor de revenda. Com `price`
 * o pack é cobrado na mesma transação; devolve null se o saldo não chegar.
 */
export async function awardCards(client: DreemyClient, userId: string, cards: AwardedCard[], price = 0): Promise<AwardResult | null> {
    const result = await awardCardsWithStatus(client, userId, cards, price);
    return result.ok ? { duplicates: result.duplicates } : null;
}
