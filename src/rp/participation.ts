import { financialTransaction } from "../economy/wallet";
import { Prisma, type PrismaClient } from "@prisma/client";
import { canControl, npcSide } from "./narration";
import type { StreetLobbyState, StreetMatchState } from "./types";
import type { StreetMatchRow } from "./streetMatch";

export class MatchParticipationError extends Error {
    constructor(userId: string) {
        super(
            `O jogador <@${userId}> já participa ou narra outra partida. Encerre o vínculo anterior antes de iniciar ou entrar em outra.`,
        );
        this.name = "MatchParticipationError";
    }
}
export const PARTICIPATION_LOBBY_MS = 10 * 60_000;
/** A live match reserves its participants until it is explicitly ended, even after inactivity. */
export function reservesPlayer(row: StreetMatchRow, userId: string, now = Date.now()): boolean {
    const state = row.state as Partial<StreetMatchState & StreetLobbyState> | null;
    if (row.status === "live" && state?.phase === "ended") return false;
    if (row.status !== "live" && !(row.status === "lobby" && row.createdAt.getTime() > now - PARTICIPATION_LOBBY_MS)) return false;
    if (row.homePlayers.includes(userId) || row.awayPlayers.includes(userId)) return true;
    if (row.status === "lobby" && (row.challengedId === userId || userId in (state?.invited ?? {}))) return true;
    return Object.entries(state?.narration?.assignments ?? {}).some(([id, controller]) => {
        if (controller !== userId) return false;
        if (state?.matchType === "street") return canControl(state as StreetMatchState, userId, id);
        const side = npcSide(id);
        return (
            !!side &&
            state?.narration?.modes[side] === "manual" &&
            Number(id.split(":")[2]) < 7 - (side === "home" ? row.homePlayers : row.awayPlayers).length
        );
    });
}
/** Shared by all entry paths, including transactions; no Discord calls or writes. */
export async function blockingParticipation(
    db: PrismaClient | Prisma.TransactionClient,
    ids: string[],
    excludeUuid?: string,
    excludeFixture?: string,
): Promise<string | null> {
    const players = [...new Set(ids)].filter((id) => !id.startsWith("npc:"));
    if (!players.length) return null;
    const rows = await db.dreemyrp_street_matches.findMany({
        where: {
            ...(excludeUuid ? { uuid: { not: excludeUuid } } : {}),
            OR: [{ status: "live" }, { status: "lobby", createdAt: { gt: new Date(Date.now() - PARTICIPATION_LOBBY_MS) } }],
        },
    });
    for (const id of players) if (rows.some((row) => row.uuid !== excludeUuid && reservesPlayer(row, id))) return id;
    const members = await db.dreemyrp_members.findMany({
        where: { discordId: { in: players }, leftAt: null },
        select: { clubId: true, discordId: true },
    });
    const clubs = [...new Set(members.map((m) => m.clubId))];
    if (!clubs.length) return null;
    const ownMatch = excludeUuid ? await db.dreemyrp_street_matches.findUnique({ where: { uuid: excludeUuid } }) : null;
    const ownFixture = excludeFixture ?? (ownMatch?.state as Partial<StreetMatchState> | null)?.clubFixture?.fixtureId;
    const fixture = await db.dreemyrp_fixtures.findFirst({
        where: { clubId: { in: clubs }, status: "live", ...(ownFixture ? { uuid: { not: ownFixture } } : {}) },
    });
    return fixture ? (members.find((m) => m.clubId === fixture.clubId)?.discordId ?? players[0]) : null;
}
export async function assertFreeForMatch(
    db: PrismaClient | Prisma.TransactionClient,
    ids: string[],
    excludeUuid?: string,
    excludeFixture?: string,
): Promise<void> {
    if ("$transaction" in db) return financialTransaction(db, (tx) => assertFreeForMatch(tx, ids, excludeUuid, excludeFixture));
    const players = [...new Set(ids)].filter((id) => !id.startsWith("npc:")).sort();
    if (!players.length) return;
    for (const id of players)
        await db.$queryRaw(Prisma.sql`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`rp-participation:${id}`}, 0))`);
    const blocked = await blockingParticipation(db, players, excludeUuid, excludeFixture);
    if (blocked) throw new MatchParticipationError(blocked);
}
