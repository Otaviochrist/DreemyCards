import type { InputJsonValue } from "@prisma/client/runtime/library";
import type { dreemyrp_sheets } from "@prisma/client";
import type DreemyClient from "../client";
import { ATTR_DEFAULT, DIE_MAX_TRAINED, DIE_MIN, RP_ATTRS, TRAINABLE_SLOTS, type RpAttr } from "../config/rp";
import type { DiceMap, MatchState, StreetMatchState } from "./types";
import { emptyDice } from "./types";
import { isStreetLiveId, rawStreetId, saveStreetState } from "./streetMatch";

export function parseDice(json: unknown): DiceMap {
    const base = emptyDice(ATTR_DEFAULT);
    if (!json || typeof json !== "object") return base;
    const raw = json as Record<string, unknown>;
    for (const attr of RP_ATTRS) {
        const value = Number(raw[attr]);
        if (Number.isFinite(value)) base[attr] = Math.min(DIE_MAX_TRAINED, Math.max(DIE_MIN - 1, Math.floor(value)));
    }
    return base;
}

export async function getSheet(client: DreemyClient, discordId: string) {
    return client.prisma.dreemyrp_sheets.findUnique({ where: { discordId } });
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

export async function saveMatch(client: DreemyClient, liveId: string, state: MatchState) {
    if (isStreetLiveId(liveId)) {
        await saveStreetState(client, rawStreetId(liveId), state as StreetMatchState);
        return;
    }
    await client.prisma.dreemyrp_lives.update({
        where: { uuid: liveId },
        data: { state: state as unknown as InputJsonValue },
    });
}

export function parseState(json: unknown): MatchState {
    return json as MatchState;
}

export function isTrained(trained: string[], attr: RpAttr): boolean {
    return trained.includes(attr);
}

export function canTrain(trained: string[], attr: RpAttr): boolean {
    if (trained.includes(attr)) return true;
    return trained.length < TRAINABLE_SLOTS;
}

export type TrainResult = { ok: true; sheet: dreemyrp_sheets } | { ok: false; error: string; needsConfirm?: RpAttr };

export async function applyTrainPoint(
    client: DreemyClient,
    sheet: dreemyrp_sheets,
    attr: RpAttr,
    confirmThird: boolean,
): Promise<TrainResult> {
    if (sheet.xp < 1) return { ok: false, error: "Você não tem pontos de treino." };
    const dice = parseDice(sheet.dice);
    if (dice[attr] >= DIE_MAX_TRAINED) return { ok: false, error: "Este atributo já está no máximo." };
    const trained = [...sheet.trained];
    const openingSlot = !trained.includes(attr);
    if (openingSlot && trained.length >= TRAINABLE_SLOTS) {
        return { ok: false, error: `Só ${TRAINABLE_SLOTS} atributos treináveis. Use redistribuir.` };
    }
    if (openingSlot && trained.length === TRAINABLE_SLOTS - 1 && !confirmThird) {
        return { ok: false, error: "confirm", needsConfirm: attr };
    }
    if (openingSlot) trained.push(attr);
    dice[attr] += 1;
    const next = await client.prisma.dreemyrp_sheets.update({
        where: { uuid: sheet.uuid },
        data: { dice: dice as unknown as InputJsonValue, trained, xp: sheet.xp - 1 },
    });
    return { ok: true, sheet: next };
}
