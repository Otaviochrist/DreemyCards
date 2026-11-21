import type { Guild } from "discord.js";
import type { Prisma, PrismaClient } from "@prisma/client";
import { NATIONALITIES, type Nationality } from "../config/nationalities";
import { isRecord } from "../functions/jsonGuards";

export type DeliveryState = "done" | "failed" | "uncertain";
/** `gone`: a pessoa não está mais no servidor; não há o que entregar. */
type Delivery = { state: DeliveryState; granted: boolean; gone: boolean; error?: unknown };

/** Entrega o cargo da seleção e tira os de outras seleções. Nunca lança; o resultado diz o que ficou feito. */
export async function deliverRole(guild: Guild, country: Nationality, discordId: string): Promise<Delivery> {
    let granted = false;
    try {
        const member = await guild.members.fetch({ user: discordId, force: true });
        await member.roles.add(country.roleId, "Nacionalidade escolhida na criação da ficha");
        granted = true;
        const previousRoles = NATIONALITIES.filter((option) => option.roleId !== country.roleId && member.roles.cache.has(option.roleId));
        // An array uses a full role-set PATCH based on a stale cache in discord.js.
        // Individual DELETEs preserve the newly granted role and unrelated role changes.
        for (const previousRole of previousRoles) await member.roles.remove(previousRole.roleId, "Manter apenas a nacionalidade escolhida");
        return { state: "done", granted, gone: false };
    } catch (error) {
        const status = isRecord(error) ? Number(error.status) || 0 : 0;
        const gone = isRecord(error) && error.code === 10007; // Unknown Member
        // A definitive rejection made no grant. An ambiguous network outcome keeps its
        // temporary delivery reservation until a later attempt resolves the pending role.
        const definitive = granted || (status >= 400 && status < 500 && status !== 429);
        return { state: definitive ? "failed" : "uncertain", granted, gone, error };
    }
}

export type DeliveryFields = {
    nationalityRolePending: boolean;
    nationalityRoleDeliveryState: "issuing" | DeliveryState;
    nationalityRoleDeliveredAt?: number;
    nationalityRoleIssuedAt?: number;
    nationalityRoleAttempts?: number;
    nationalityRoleRetryAt?: number;
};

/** Patch just delivery fields; preserve concurrent appearance/statistics edits. Só grava se a entrega ainda é a mesma. */
export async function saveDelivery(db: PrismaClient | Prisma.TransactionClient, sheetUuid: string, deliveryId: string, fields: DeliveryFields): Promise<boolean> {
    const updated = await db.$executeRaw`UPDATE dreemyrp_sheets
        SET stats = stats::jsonb || ${JSON.stringify(fields)}::jsonb
        WHERE uuid = ${sheetUuid} AND stats->>'nationalityRoleDeliveryId' = ${deliveryId}`;
    return updated === 1;
}

/** Primeira nova tentativa um minuto depois; dobra a cada falha, até uma hora. */
export const ROLE_RETRY_BASE_MS = 60_000;
export const ROLE_RETRY_CAP_MS = 60 * 60_000;
/** Depois disto o bot para de tentar e a pendência fica com a staff (cerca de 7 horas no total). */
export const ROLE_RETRY_MAX_ATTEMPTS = 12;
/** Entrega em `issuing` mais nova que isto ainda pode estar sendo feita pela própria criação da ficha. */
export const ROLE_ISSUING_GRACE_MS = 2 * 60_000;

export function roleRetryDelayMs(attempts: number): number {
    return Math.min(ROLE_RETRY_CAP_MS, ROLE_RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1));
}
