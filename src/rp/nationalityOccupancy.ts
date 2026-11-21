import type { Guild } from "discord.js";
import { INFLUENCER_ROLE } from "../config/playerRoles";
import { NATIONALITIES, NATIONALITY_LIMIT } from "../config/nationalities";
import { NationalityError } from "./nationalityError";
import { nationalityPayload } from "./nationalityUi";

/** REST pagination: never count role.members, which may contain only a partial member cache.
 * Requires Server Members Intent enabled in the Developer Portal, but no new Gateway intents.
 */
async function countryRoleHolders(guild: Guild, roleIds: readonly string[]): Promise<Map<string, Set<string>>> {
    const holders = new Map(roleIds.map((roleId) => [roleId, new Set<string>()]));
    let after: string | undefined;
    for (;;) {
        const members = await guild.members.list({ limit: 1000, after, cache: false });
        for (const member of members.values()) {
            // Influencer não ocupa vaga de seleção, mesmo com o cargo do país.
            if (member.roles.cache.has(INFLUENCER_ROLE)) continue;
            for (const [roleId, users] of holders) {
                if (member.roles.cache.has(roleId)) users.add(member.id);
            }
        }
        if (members.size < 1000) return holders;
        const last = [...members.keys()].reduce((a, b) => (BigInt(a) > BigInt(b) ? a : b));
        if (after && BigInt(last) <= BigInt(after))
            throw new NationalityError("Não foi possível conferir todas as vagas. Tente novamente.");
        after = last;
    }
}

export async function countryRoleCount(guild: Guild, roleId: string): Promise<{ count: number; holders: Set<string> }> {
    const holders = (await countryRoleHolders(guild, [roleId])).get(roleId)!;
    return { count: holders.size, holders };
}

/** Retrato dos cargos de seleção de um servidor, tirado fora de qualquer transação. */
export type Occupancy = { startedAt: number; roleIds: ReadonlySet<string>; holders: Map<string, Set<string>> };

/** A listagem de membros é paginada e cara; o retrato vale por este tempo para o menu e para a confirmação. */
export const OCCUPANCY_TTL_MS = 10_000;
/** Folga para a listagem do Discord ainda não refletir um cargo recém-entregue. */
export const OCCUPANCY_LAG_MS = 5_000;

const occupancyCache = new Map<string, { expiresAt: number; value: Promise<Occupancy> }>();

async function loadOccupancy(guild: Guild): Promise<Occupancy> {
    const startedAt = Date.now();
    const roles = await guild.roles.fetch();
    const roleIds = NATIONALITIES.filter((country) => roles.has(country.roleId)).map((country) => country.roleId);
    return { startedAt, roleIds: new Set(roleIds), holders: await countryRoleHolders(guild, roleIds) };
}

/** Pedidos simultâneos compartilham uma única consulta ao Discord; falha não fica guardada. */
export function guildOccupancy(guild: Guild): Promise<Occupancy> {
    const now = Date.now();
    const cached = occupancyCache.get(guild.id);
    if (cached && cached.expiresAt > now) return cached.value;
    for (const [id, entry] of occupancyCache) if (entry.expiresAt <= now) occupancyCache.delete(id);
    const value = loadOccupancy(guild);
    occupancyCache.set(guild.id, { expiresAt: now + OCCUPANCY_TTL_MS, value });
    value.catch(() => {
        if (occupancyCache.get(guild.id)?.value === value) occupancyCache.delete(guild.id);
    });
    return value;
}


export function clearOccupancyCache(): void {
    occupancyCache.clear();
}

export function vacancyError(error: unknown): string {
    const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
    return status === 403
        ? "O Discord bloqueou a consulta de vagas. Peça à staff para conferir o Server Members Intent no Discord Developer Portal."
        : "Não foi possível conferir as vagas no Discord. Tente novamente em instantes.";
}

export async function availableNationalityPayload(guild: Guild, discordId: string, ids: readonly string[]) {
    try {
        const { roleIds, holders } = await guildOccupancy(guild);
        const available = NATIONALITIES.filter(({ roleId }) => {
            if (!roleIds.has(roleId)) return false;
            const users = holders.get(roleId)!;
            return users.size < NATIONALITY_LIMIT || users.has(discordId);
        });
        return nationalityPayload(ids, available);
    } catch (error) {
        console.error("[nationality] Falha ao consultar os membros:", error);
        return nationalityPayload(ids, [], `${vacancyError(error)} Abra \`/ficha\` para tentar novamente.`);
    }
}
