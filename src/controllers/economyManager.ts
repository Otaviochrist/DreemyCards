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
        return await client.prisma.$transaction(
            async (tx) => {
                const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
                if (!user) return { ok: false, reason: "not_found" } as const;
                if (user.elenco.includes(playerId)) return { ok: false, reason: "already_owned" } as const;
                if (user.money < BigInt(price)) return { ok: false, reason: "insufficient_funds" } as const;
                await tx.dreemycards_users.update({
                    where: { id: userId },
                    data: { money: { decrement: BigInt(price) }, elenco: { push: playerId } },
                });
                return { ok: true } as const;
            },
            { isolationLevel: "Serializable" },
        );
    } catch (error) {
        if (isSerializationFailure(error)) return { ok: false, reason: "conflict" } as const;
        throw error;
    }
}

export async function sellPlayer(client: DreemyClient, userId: string, playerId: string, price: number): Promise<EconomyResult> {
    try {
        return await client.prisma.$transaction(
            async (tx) => {
                const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
                if (!user) return { ok: false, reason: "not_found" } as const;
                const index = user.elenco.indexOf(playerId);
                if (index === -1) return { ok: false, reason: "not_owned" } as const;

                const elenco = [...user.elenco];
                elenco.splice(index, 1);
                const jogadores = clearPlayerFromLineup(user.jogadores, playerId);
                await tx.dreemycards_users.update({
                    where: { id: userId },
                    data: { money: { increment: BigInt(price) }, elenco, jogadores },
                });
                return { ok: true } as const;
            },
            { isolationLevel: "Serializable" },
        );
    } catch (error) {
        if (isSerializationFailure(error)) return { ok: false, reason: "conflict" } as const;
        throw error;
    }
}

export type AwardedCard = { id: string; resaleValue: number };
export type AwardResult = { duplicates: Set<string> };

/**
 * Adiciona as cartas ao elenco numa única transação. Repetidas (já no elenco ou
 * repetidas no próprio lote) viram dinheiro pelo valor de revenda. Com `price`
 * o pack é cobrado na mesma transação; devolve null se o saldo não chegar.
 */
export async function awardCards(client: DreemyClient, userId: string, cards: AwardedCard[], price = 0): Promise<AwardResult | null> {
    try {
        return await client.prisma.$transaction(
            async (tx) => {
                const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
                if (!user || user.money < BigInt(price)) return null;

                const elenco = [...user.elenco];
                const duplicates = new Set<string>();
                let resaleTotal = 0;
                for (const card of cards) {
                    if (elenco.includes(card.id)) {
                        duplicates.add(card.id);
                        resaleTotal += card.resaleValue;
                    } else {
                        elenco.push(card.id);
                    }
                }

                await tx.dreemycards_users.update({
                    where: { id: userId },
                    data: { money: { increment: BigInt(resaleTotal - price) }, elenco },
                });
                return { duplicates };
            },
            { isolationLevel: "Serializable" },
        );
    } catch (error) {
        if (isSerializationFailure(error)) return null;
        throw error;
    }
}

export async function addMoney(client: DreemyClient, userId: string, amount: number): Promise<void> {
    await client.prisma.dreemycards_users.update({
        where: { id: userId },
        data: { money: { increment: BigInt(amount) } },
    });
}

export async function claimCooldown(client: DreemyClient, userId: string, field: CooldownField, durationMs: number): Promise<boolean> {
    const now = BigInt(Date.now());
    const update = await client.prisma.dreemycards_users.updateMany({
        where: { id: userId, [field]: { lte: now } },
        data: { [field]: now + BigInt(durationMs) },
    });
    return update.count === 1;
}

/** Devolve um cooldown consumido (ex.: o usuário não chegou a receber a recompensa). */
export async function refundCooldown(client: DreemyClient, userId: string, field: CooldownField): Promise<void> {
    await client.prisma.dreemycards_users.update({
        where: { id: userId },
        data: { [field]: BigInt(0) },
    });
}
