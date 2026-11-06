import { PROMISE_XP_COST, trainingCost } from "./promise";
import { gameFingerprint, preservePublication } from "./stateRevision";
import { financialTransaction } from "../economy/wallet";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import type { dreemyrp_sheets } from "@prisma/client";
import type DreemyClient from "../client";
import {
    DIE_MAX_TRAINED,
    POSITION_STARTING_TRAINING,
    RP_ATTRS,
    TRAINING_OUTCOME_CHANCES,
    TRAINABLE_SLOTS,
    type RpAttr,
    type RpPosition,
} from "../config/rp";
import type { DiceMap, MatchState, StreetMatchState } from "./types";
import { emptyDice } from "./types";
import { isStreetLiveId, rawStreetId, saveStreetState } from "./streetMatch";
import { readDiceState, readMatchState } from "./stateJson";

export function parseDice(json: unknown): DiceMap {
    return readDiceState(json);
}

export function parseTrained(value: unknown): RpAttr[] {
    if (!Array.isArray(value)) return [];
    const attrs = value
        .filter((attr): attr is string => typeof attr === "string")
        .map((attr) => (attr === "chuteColocado" ? "chute" : attr))
        .filter((attr): attr is RpAttr => (RP_ATTRS as readonly string[]).includes(attr));
    return [...new Set(attrs)];
}

export function trainingXpProgress(xp: number, discounts = 0): string {
    const discounted = Math.min(discounts, Math.floor(xp / PROMISE_XP_COST));
    const remaining = xp - discounted * PROMISE_XP_COST;
    const cost = trainingCost(discounts - discounted);
    const available = discounted + Math.floor(remaining / cost);
    const progress = remaining % cost;
    return available > 0
        ? `Aumentos de dado disponíveis: ${available} · próximo progresso: ${progress}/${cost} XP.`
        : `Progresso para aumentar um dado: ${progress}/${cost} XP.`;
}

export type TrainingOutcome = keyof typeof TRAINING_OUTCOME_CHANCES;

export function rollTrainingOutcome(random: () => number = Math.random): TrainingOutcome {
    const roll = Math.min(199, Math.floor(random() * 200));
    if (roll < TRAINING_OUTCOME_CHANCES.normal) return "normal";
    if (roll === TRAINING_OUTCOME_CHANCES.normal) return "poor";
    if (roll === TRAINING_OUTCOME_CHANCES.normal + TRAINING_OUTCOME_CHANCES.poor) return "good";
    return "injury";
}

export function initialSheetProgress(position: RpPosition): { dice: DiceMap; trained: RpAttr[] } {
    const dice = emptyDice();
    const attr = POSITION_STARTING_TRAINING[position];
    dice[attr] += 1;
    return { dice, trained: [attr] };
}

export async function getSheet(client: DreemyClient, discordId: string) {
    return client.prisma.dreemyrp_sheets.findUnique({ where: { discordId } });
}

export async function resolveTraining(
    client: DreemyClient,
    sheet: dreemyrp_sheets,
    random: () => number = Math.random,
    day = new Date().toISOString().slice(0, 10),
): Promise<{ ok: true; sheet: dreemyrp_sheets; outcome: TrainingOutcome } | { ok: false; reason: "cooldown" | "missing" }> {
    const outcome = rollTrainingOutcome(random);
    const xpByOutcome: Record<TrainingOutcome, number> = { normal: 1, poor: 0, good: 2, injury: 0 };
    const claimed = await client.prisma.dreemyrp_sheets.updateMany({
        where: { uuid: sheet.uuid, dailyTrainingDay: { not: day } },
        data: {
            dailyTrainingDay: day,
            xp: { increment: xpByOutcome[outcome] },
            injuryGames: { increment: outcome === "injury" ? 1 : 0 },
        },
    });
    if (claimed.count === 0) {
        const current = await client.prisma.dreemyrp_sheets.findUnique({ where: { uuid: sheet.uuid } });
        return { ok: false, reason: current ? "cooldown" : "missing" };
    }
    const updated = await client.prisma.dreemyrp_sheets.findUnique({ where: { uuid: sheet.uuid } });
    return updated ? { ok: true, sheet: updated, outcome } : { ok: false, reason: "missing" };
}

export async function activeClubFor(client: DreemyClient, discordId: string) {
    const member = await client.prisma.dreemyrp_members.findFirst({
        where: { discordId, leftAt: null },
        orderBy: { joinedAt: "desc" },
    });
    if (!member) return null;
    const club = await client.prisma.dreemyrp_clubs.findUnique({ where: { uuid: member.clubId } });
    return club ? { member, club } : null;
}

export async function clubRoster(client: DreemyClient, clubId: string) {
    return client.prisma.dreemyrp_members.findMany({ where: { clubId, leftAt: null } });
}

export async function saveMatch(client: DreemyClient, liveId: string, state: MatchState, before: MatchState) {
    if (isStreetLiveId(liveId)) {
        await saveStreetState(client, rawStreetId(liveId), state as StreetMatchState);
        return;
    }
    for (let attempt = 0; attempt < 4; attempt++) {
        const current = await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: liveId } });
        const stored = current ? readMatchState(current.state, `lives:${liveId}`) : null;
        if (!current || !stored || gameFingerprint(stored) !== gameFingerprint(before))
            throw new Error("O jogo mudou enquanto o lance era preparado. Confira o status e envie o comando novamente.");
        const merged = preservePublication(state, stored);
        const saved = await client.prisma.dreemyrp_lives.updateMany({
            where: { uuid: liveId, updatedAt: current.updatedAt },
            data: { state: merged as unknown as InputJsonValue },
        });
        if (saved.count) return;
    }
    throw new Error("Muitas atualizações ao mesmo tempo. Confira o status e envie o comando novamente.");
}

export function parseState(json: unknown): MatchState | null {
    return readMatchState(json);
}

export function isTrained(trained: string[], attr: RpAttr): boolean {
    return parseTrained(trained).includes(attr);
}

export function canTrain(trained: string[], attr: RpAttr): boolean {
    const normalized = parseTrained(trained);
    if (normalized.includes(attr)) return true;
    return normalized.length < TRAINABLE_SLOTS;
}

export type TrainResult = { ok: true; sheet: dreemyrp_sheets } | { ok: false; error: string; needsConfirm?: RpAttr };

export async function applyTrainPoint(
    client: DreemyClient,
    sheet: dreemyrp_sheets,
    attr: RpAttr,
    confirmThird: boolean,
): Promise<TrainResult> {
    return financialTransaction(client.prisma, async (tx): Promise<TrainResult> => {
        const current = await tx.dreemyrp_sheets.findUnique({ where: { uuid: sheet.uuid } });
        if (!current || current.skillId === null)
            return { ok: false, error: "Ficha não encontrada ou ainda não configurada. Abra /ficha novamente." };
        const cost = trainingCost(current.promiseDiscounts);
        if (current.xp < cost) {
            return { ok: false, error: `Você tem ${current.xp}/${cost} XP. Acumule mais XP para aumentar este atributo.` };
        }
        const dice = parseDice(current.dice);
        if (dice[attr] >= DIE_MAX_TRAINED) return { ok: false, error: "Este atributo já está no máximo." };
        const trained = parseTrained(current.trained);
        const openingSlot = !trained.includes(attr);
        if (openingSlot && trained.length >= TRAINABLE_SLOTS) {
            return { ok: false, error: `Só ${TRAINABLE_SLOTS} atributos treináveis. Use redistribuir.` };
        }
        if (openingSlot && trained.length === TRAINABLE_SLOTS - 1 && !confirmThird) {
            return { ok: false, error: "confirm", needsConfirm: attr };
        }
        if (openingSlot) trained.push(attr);
        dice[attr] += 1;
        const next = await tx.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: {
                dice: dice as unknown as InputJsonValue,
                trained,
                xp: { decrement: cost },
                ...(current.promiseDiscounts > 0 ? { promiseDiscounts: { decrement: 1 } } : {}),
            },
        });
        return { ok: true, sheet: next };
    });
}
