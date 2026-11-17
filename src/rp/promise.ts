import type { PrismaClient } from "@prisma/client";
import { financialTransaction, type Tx } from "../economy/wallet";
import { rollDie } from "./dice";
import { DIE_MAX_TRAINED, SELECTABLE_RP_ATTRS, TRAINABLE_SLOTS, XP_PER_ROLL_UPGRADE, type RpAttr } from "../config/rp";
import type { DiceMap } from "./types";

export const PROMISE_DISCOUNTS = 3;
export const PROMISE_XP_COST = 4;

export class PromiseAllocationRequired extends Error {
    constructor(readonly roll: number) {
        super("Distribua as três faces de Promessa.");
    }
}

export function isPromiseRoll(roll: number | null): boolean {
    return roll === 11 || roll === 12;
}

export function isPromiseAttribute(value: string): value is RpAttr {
    return SELECTABLE_RP_ATTRS.some((attribute) => attribute === value);
}

export function allocatePromise(progress: { dice: DiceMap; trained: RpAttr[] }, faces: readonly string[]): string | null {
    if (faces.length !== 3 || !faces.every(isPromiseAttribute)) return "Escolha um atributo para cada uma das três faces.";
    const trained = [...new Set([...progress.trained, ...faces])];
    if (trained.length > TRAINABLE_SLOTS)
        return "A posição já ocupa um slot. Distribua as faces usando no máximo três atributos treináveis.";
    const dice = { ...progress.dice };
    for (const attribute of faces) {
        if (++dice[attribute] > DIE_MAX_TRAINED) return `O dado não pode passar de d${DIE_MAX_TRAINED}.`;
    }
    progress.dice = dice;
    progress.trained = trained;
    return null;
}

export function trainingCost(discounts = 0): number {
    return discounts > 0 ? PROMISE_XP_COST : XP_PER_ROLL_UPGRADE;
}

export function getOrCreatePromiseRoll(db: PrismaClient | Tx, discordId: string, random: () => number = Math.random) {
    return financialTransaction(db, async (tx) => {
        const account = await tx.dreemyrp_promise_rolls.upsert({
            where: { discordId },
            create: { discordId, roll: rollDie(12, random) },
            update: { discordId },
        });
        if (!account.used) return account;
        const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId }, select: { uuid: true } });
        if (sheet) return account;
        // Compatibilidade com personagens encerrados antes da regra de sorteio por personagem.
        return tx.dreemyrp_promise_rolls.update({ where: { discordId }, data: { roll: rollDie(12, random), used: false } });
    });
}
