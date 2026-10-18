import type { dreemyrp_street_matches, Prisma } from "@prisma/client";
import type DreemyClient from "../client";
import { WO_MS } from "../config/rp";
import type { StreetLobbyState, StreetMatchState, StreetSide } from "./types";

export type StreetMatchRow = dreemyrp_street_matches;

export const STREET_LOBBY_MS = 10 * 60_000;
export const STREET_SIDE_MAX = 7;

export async function streetMatchById(client: DreemyClient, uuid: string): Promise<StreetMatchRow | null> {
    return client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid } });
}

export async function createStreetMatch(
    client: DreemyClient,
    data: Pick<StreetMatchRow, "uuid" | "challengerId" | "challengedId" | "homeCaptain" | "homePlayers" | "npcConst" | "channelId">,
): Promise<StreetMatchRow> {
    return client.prisma.dreemyrp_street_matches.create({ data: { ...data, awayPlayers: [] } });
}

/**
 * Optimistic update: only writes if the row is still in `status` and was not touched since it was read.
 * `apply` returns the patch, or a string error to abort.
 */
export async function mutateStreetMatch(
    client: DreemyClient,
    uuid: string,
    status: "lobby" | "live",
    apply: (row: StreetMatchRow) => Prisma.dreemyrp_street_matchesUpdateManyMutationInput | string,
): Promise<{ ok: true; row: StreetMatchRow } | { ok: false; error: string }> {
    for (let attempt = 0; attempt < 3; attempt++) {
        const row = await streetMatchById(client, uuid);
        if (!row || row.status !== status) return { ok: false, error: "Este amistoso não está mais disponível." };
        const patch = apply(row);
        if (typeof patch === "string") return { ok: false, error: patch };
        const changed = await client.prisma.dreemyrp_street_matches.updateMany({
            where: { uuid, status, updatedAt: row.updatedAt },
            data: patch,
        });
        if (changed.count > 0) {
            if ((row.state as Partial<StreetMatchState> | null)?.clubFixture && patch.status === "done") {
                const { settleScheduledStreet } = await import("./settlement");
                await settleScheduledStreet(client, uuid);
            }
            if (row.competitionFixtureId) {
                const { advanceCompetition } = await import("../competitions/live");
                await advanceCompetition(client, uuid);
            }
            const updated = await streetMatchById(client, uuid);
            if (updated) return { ok: true, row: updated };
        }
    }
    return { ok: false, error: "Muitas ações ao mesmo tempo. Tente de novo." };
}

function activeWindow(now = Date.now()): Prisma.dreemyrp_street_matchesWhereInput {
    return {
        OR: [
            { status: "lobby", createdAt: { gt: new Date(now - STREET_LOBBY_MS) } },
            { status: "live", updatedAt: { gt: new Date(now - WO_MS) } },
            { status: "live", competitionFixtureId: { not: null } },
        ],
    };
}

export async function streetMatchesForUser(client: DreemyClient, discordId: string, excludeUuid?: string): Promise<StreetMatchRow[]> {
    const rows = await client.prisma.dreemyrp_street_matches.findMany({
        where: { AND: [activeWindow(), excludeUuid ? { uuid: { not: excludeUuid } } : {}] },
    });
    return rows.filter(
        (row) =>
            row.homePlayers.includes(discordId) ||
            row.awayPlayers.includes(discordId) ||
            row.challengedId === discordId ||
            (row.status === "lobby" && discordId in lobbyState(row).invited),
    );
}

export async function liveStreetMatchFor(client: DreemyClient, discordId: string): Promise<StreetMatchRow | null> {
    const rows = await client.prisma.dreemyrp_street_matches.findMany({
        where: { status: "live", OR: [{ updatedAt: { gt: new Date(Date.now() - WO_MS) } }, { competitionFixtureId: { not: null } }] },
    });
    return (
        rows.find(
            (row) =>
                row.homePlayers.includes(discordId) ||
                row.awayPlayers.includes(discordId) ||
                Object.values(streetStateOf(row)?.narration?.assignments ?? {}).includes(discordId),
        ) ?? null
    );
}

export async function hasOfficialLive(client: DreemyClient, discordId: string): Promise<boolean> {
    const member = await client.prisma.dreemyrp_members.findFirst({ where: { discordId, leftAt: null } });
    if (!member) return false;
    const fixture = await client.prisma.dreemyrp_fixtures.findFirst({ where: { clubId: member.clubId, status: "live" } });
    return Boolean(fixture);
}

export async function busyElsewhere(client: DreemyClient, discordId: string, excludeUuid?: string): Promise<boolean> {
    if ((await streetMatchesForUser(client, discordId, excludeUuid)).length > 0) return true;
    return hasOfficialLive(client, discordId);
}

export function lobbyExpired(row: StreetMatchRow, now = Date.now()): boolean {
    return row.status === "lobby" && now - row.createdAt.getTime() >= STREET_LOBBY_MS;
}

export function lobbyState(row: StreetMatchRow): StreetLobbyState {
    const state = row.state as Partial<StreetLobbyState> | null;
    return {
        ready: state?.ready ?? { home: false, away: false },
        invited: state?.invited ?? {},
        narration: state?.narration,
        guildId: state?.guildId,
        opponentMode: state?.opponentMode,
    };
}

export function streetStateOf(row: StreetMatchRow): StreetMatchState | null {
    const state = row.state as StreetMatchState | null;
    return state && state.matchType === "street" ? state : null;
}

export async function saveStreetState(client: DreemyClient, uuid: string, state: StreetMatchState): Promise<void> {
    await client.prisma.dreemyrp_street_matches.update({
        where: { uuid },
        data: { state: state as unknown as Prisma.InputJsonValue, status: state.phase === "ended" ? "done" : "live" },
    });
    if (state.clubFixture && state.phase === "ended") {
        const { settleScheduledStreet } = await import("./settlement");
        await settleScheduledStreet(client, uuid);
    }
    if (state.competition) {
        const { advanceCompetition } = await import("../competitions/live");
        await advanceCompetition(client, uuid);
    }
}

export function streetLiveId(uuid: string): string {
    return `street:${uuid}`;
}

export function isStreetLiveId(liveId: string): boolean {
    return liveId.startsWith("street:");
}

export function rawStreetId(liveId: string): string {
    return liveId.slice("street:".length);
}

export function playersForSide(row: Pick<StreetMatchRow, "homePlayers" | "awayPlayers">, side: StreetSide): string[] {
    return side === "home" ? row.homePlayers : row.awayPlayers;
}

export function sideOf(row: Pick<StreetMatchRow, "homePlayers" | "awayPlayers">, discordId: string): StreetSide | null {
    if (row.homePlayers.includes(discordId)) return "home";
    if (row.awayPlayers.includes(discordId)) return "away";
    return null;
}

/** Older rows derive their guild from the original channel; fail closed if unavailable. */
export async function streetInGuild(client: DreemyClient, row: StreetMatchRow, guildId: string | null): Promise<boolean> {
    if (!guildId) return false;
    const state = row.state as Partial<StreetMatchState> | null;
    const expected = state?.guildId ?? state?.competition?.guildId ?? state?.overviewContext?.guildId;
    if (expected) return expected === guildId;
    if (!row.channelId) return false;
    const channel = await client.channels.fetch(row.channelId).catch(() => null);
    return !!channel && "guildId" in channel && channel.guildId === guildId;
}
