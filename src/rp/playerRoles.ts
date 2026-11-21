import { NATIONALITIES, nationalityByCode, sheetNationality } from "../config/nationalities";
import { randomUUID } from "node:crypto";
import { parsePlayerGender, sheetPlayerGender, type PlayerGender } from "./sheetIdentity";
import type { Prisma } from "@prisma/client";
import { Routes, type RESTGetAPIGuildMemberResult } from "discord.js";
import type DreemyClient from "../client";
import {
    CLUB_ROLES,
    FEMALE_ROLE,
    INFLUENCER_ROLE,
    MALE_ROLE,
    NO_PROMISE_ROLE,
    PLAYER_ROLE_GUILD,
    POSITION_ROLES,
    PROMISE_ROLE,
    SKILL_ROLES,
    STAR_ROLES,
    WITHOUT_CLUB,
    WITHOUT_SHEET,
    WITH_SHEET,
} from "../config/playerRoles";

const managed = [
    WITH_SHEET,
    WITHOUT_SHEET,
    WITHOUT_CLUB,
    PROMISE_ROLE,
    NO_PROMISE_ROLE,
    INFLUENCER_ROLE,
    MALE_ROLE,
    FEMALE_ROLE,
    ...Object.values(POSITION_ROLES),
    ...Object.values(SKILL_ROLES),
    ...Object.values(STAR_ROLES),
    ...Object.values(CLUB_ROLES),
];
export const ROLES_PENDING = "A alteração foi salva. A atualização dos cargos no Discord está pendente.";

export async function queuePlayerRoles(
    tx: Prisma.TransactionClient,
    guildId: string | null | undefined,
    discordId: string,
    clearNationality = false,
) {
    if (guildId !== PLAYER_ROLE_GUILD) return;
    const version = randomUUID();
    await tx.dreemyrp_role_sync.upsert({
        where: { discordId },
        create: { discordId, version, ...(clearNationality ? { clearNationality } : {}) },
        update: { version, retryAt: new Date(), ...(clearNationality ? { clearNationality } : {}) },
    });
}

function lookup(roles: Record<string, string>, key: string | number) {
    return Object.hasOwn(roles, key) ? roles[key] : undefined;
}

/** Promessa = as 3 faces distribuídas na criação (`PROMISE_DISCOUNTS` gasto não a apaga). */
const PROMISE_FACES = 3;

function genderRole(gender: PlayerGender | undefined): string | undefined {
    return gender === "homem" ? MALE_ROLE : gender === "mulher" ? FEMALE_ROLE : undefined;
}

export function desiredPlayerRoles(
    sheet: { skillId: string | null; position: string; fintas: number; promiseFaces?: readonly string[]; stats?: unknown } | null,
    club: string | null,
    influencer?: { nationality: string; gender?: string } | null,
) {
    const clubRole = club ? lookup(CLUB_ROLES, club) : undefined;
    if (!sheet?.skillId && influencer) {
        const country = nationalityByCode(influencer.nationality);
        return new Set(
            [WITH_SHEET, INFLUENCER_ROLE, country?.roleId, genderRole(parsePlayerGender(influencer.gender))].filter((role): role is string =>
                Boolean(role),
            ),
        );
    }
    return new Set(
        (sheet?.skillId
            ? [
                  WITH_SHEET,
                  lookup(POSITION_ROLES, sheet.position),
                  lookup(SKILL_ROLES, sheet.skillId),
                  lookup(STAR_ROLES, sheet.fintas),
                  sheet.promiseFaces?.length === PROMISE_FACES ? PROMISE_ROLE : NO_PROMISE_ROLE,
                  genderRole(sheetPlayerGender(sheet.stats)),
                  club ? clubRole : WITHOUT_CLUB,
              ]
            : [WITHOUT_SHEET, clubRole]
        ).filter((role): role is string => Boolean(role)),
    );
}

export async function syncPlayerRoles(client: DreemyClient, guildId: string | null | undefined, discordId: string): Promise<boolean> {
    if (guildId !== PLAYER_ROLE_GUILD) return true;
    try {
        return await client.prisma.$transaction(
            async (tx) => {
                const [lock] = await tx.$queryRaw<
                    { locked: boolean }[]
                >`SELECT pg_try_advisory_xact_lock(hashtext('dreemy:player-roles'), hashtext(${discordId})) AS locked`;
                if (!lock?.locked) return false;
                const job = await tx.dreemyrp_role_sync.findUnique({ where: { discordId } });
                if (!job) return true;
                const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId } });
                const member = await tx.dreemyrp_members.findFirst({ where: { discordId, leftAt: null }, orderBy: { joinedAt: "desc" } });
                const club = member && (await tx.dreemyrp_clubs.findUnique({ where: { uuid: member.clubId } }));
                const influencer = sheet?.skillId ? null : await tx.dreemyrp_influencers.findUnique({ where: { discordId } });
                const desired = desiredPlayerRoles(sheet, club?.name ?? null, influencer);
                const where = { discordId, version: job.version };
                try {
                    const signal = AbortSignal.timeout(15_000);
                    const current = (await client.rest.get(Routes.guildMember(PLAYER_ROLE_GUILD, discordId), {
                        signal,
                    })) as RESTGetAPIGuildMemberResult;
                    const held = new Set(current.roles);
                    const roles =
                        influencer || (job.clearNationality && !sheetNationality(sheet?.stats))
                            ? [...managed, ...NATIONALITIES.map((country) => country.roleId)]
                            : managed;
                    for (const role of roles) {
                        if (held.has(role) === desired.has(role)) continue;
                        const route = Routes.guildMemberRole(PLAYER_ROLE_GUILD, discordId, role);
                        try {
                            if (desired.has(role)) await client.rest.put(route, { signal });
                            else await client.rest.delete(route, { signal });
                        } catch (error) {
                            console.error("[playerRoles] Falha ao atualizar o cargo:", role, error);
                            throw error;
                        }
                    }
                } catch (error) {
                    console.error("[playerRoles] Sincronização pendente:", discordId, error);
                    await tx.dreemyrp_role_sync.updateMany({ where, data: { retryAt: new Date(Date.now() + 60_000) } });
                    return false;
                }
                return (await tx.dreemyrp_role_sync.deleteMany({ where })).count === 1;
            },
            { timeout: 30_000 },
        );
    } catch (error) {
        console.error("[playerRoles] Falha ao processar a fila:", discordId, error);
        return false;
    }
}

export function startPlayerRoleSync(client: DreemyClient) {
    let running = false;
    const tick = async () => {
        if (running) return;
        running = true;
        try {
            const jobs = await client.prisma.dreemyrp_role_sync.findMany({
                where: { retryAt: { lte: new Date() } },
                orderBy: { retryAt: "asc" },
                take: 20,
            });
            for (const job of jobs) await syncPlayerRoles(client, PLAYER_ROLE_GUILD, job.discordId);
        } catch (error) {
            console.error("[playerRoles] Falha ao consultar a fila:", error);
        } finally {
            running = false;
        }
    };
    void tick();
    setInterval(() => void tick(), 15_000).unref();
}
