import type { PrismaClient } from "@prisma/client";
import { nationalityByCode } from "../config/nationalities";
import { financialTransaction } from "../economy/wallet";
import { userErrorText } from "../functions/userError";
import { queuePlayerRoles } from "./playerRoles";
import { normalizePlayerName, parsePlayerGender, type PlayerGender } from "./sheetIdentity";

export type ServiceResult<T = void> = { ok: true; data: T } | { ok: false; cause: string };

export type InfluencerProfile = { discordId: string; name: string; gender: PlayerGender; nationality: string };
export type InfluencerSignup = { discordId: string; guildId?: string | null; name: string; gender: PlayerGender; nationality: string };

/** Erro de regra: a mensagem pode ser mostrada ao jogador. */
export class InfluencerError extends Error {}

async function attempt<T>(task: () => Promise<T>): Promise<ServiceResult<T>> {
    try {
        return { ok: true, data: await task() };
    } catch (error) {
        return { ok: false, cause: userErrorText(error, "influencer") };
    }
}

export async function findInfluencer(db: PrismaClient, discordId: string): Promise<InfluencerProfile | null> {
    const row = await db.dreemyrp_influencers.findUnique({ where: { discordId } });
    const gender = row && parsePlayerGender(row.gender);
    return row && gender ? { discordId: row.discordId, name: row.name, gender, nationality: row.nationality } : null;
}

/** Cadastro e fila de cargos na mesma transação; nenhuma chamada ao Discord acontece aqui. */
export function createInfluencer(db: PrismaClient, input: InfluencerSignup): Promise<ServiceResult<InfluencerProfile>> {
    return attempt(async () => {
        const name = normalizePlayerName(input.name);
        if (!name) throw new InfluencerError("Digite um nome com 2 a 40 caracteres, sem caracteres de controle.");
        if (!nationalityByCode(input.nationality)) throw new InfluencerError("Escolha uma nacionalidade válida.");
        return financialTransaction(db, async (tx) => {
            if (await tx.dreemyrp_sheets.findUnique({ where: { discordId: input.discordId }, select: { uuid: true } }))
                throw new InfluencerError("Você já tem ficha de jogador neste Discord.");
            if (await tx.dreemyrp_influencers.findUnique({ where: { discordId: input.discordId } }))
                throw new InfluencerError("Você já tem cadastro de Influencer neste Discord.");
            const data = { discordId: input.discordId, name, gender: input.gender, nationality: input.nationality };
            await tx.dreemyrp_influencers.create({ data });
            await queuePlayerRoles(tx, input.guildId, input.discordId);
            return { ...data, gender: input.gender };
        });
    });
}

/** Encerrar apaga o cadastro e pede para limpar também o cargo de país (a ficha de jogador não é tocada). */
export function closeInfluencer(db: PrismaClient, guildId: string | null | undefined, discordId: string): Promise<ServiceResult> {
    return attempt(async () => {
        await financialTransaction(db, async (tx) => {
            const removed = await tx.dreemyrp_influencers.deleteMany({ where: { discordId } });
            if (!removed.count) throw new InfluencerError("Você não tem cadastro de Influencer neste Discord.");
            await queuePlayerRoles(tx, guildId, discordId, true);
        });
    });
}
