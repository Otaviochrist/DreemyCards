import type { dreemyrp_street_matches, Prisma } from "@prisma/client";
import type DreemyClient from "../client";
import { financialTransaction } from "../economy/wallet";
import { assertFreeForMatch, blockingParticipation, reservesPlayer } from "./participation";
import { readStreetRecord, readStreetState } from "./stateJson";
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
    return financialTransaction(client.prisma, async (tx) => {
        await assertFreeForMatch(tx, [...data.homePlayers, ...(data.challengedId ? [data.challengedId] : [])]);
        return tx.dreemyrp_street_matches.create({ data: { ...data, awayPlayers: [] } });
    });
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
        const result = await financialTransaction(client.prisma, async (tx) => {
            const row = await tx.dreemyrp_street_matches.findUnique({ where: { uuid } });
            if (!row || row.status !== status) return { ok: false as const, error: "Este amistoso não está mais disponível." };
            const patch = apply(row);
            if (typeof patch === "string") return { ok: false as const, error: patch };
            const terminal = readStreetState(patch.state);
            if (terminal?.phase === "ended") {
                // Todo caminho de encerramento libera a partida, inclusive handlers que enviam só o estado.
                patch.status = patch.status === "cancelled" ? "cancelled" : "done";
                patch.state = {
                    ...terminal,
                    pendingAction: null,
                    pendingControllerId: null,
                    pendingDefenderId: undefined,
                    pendingSide: null,
                    pendingSince: null,
                    rolloverOffered: false,
                    ...(terminal.botDelivery?.status === "pending" &&
                    terminal.endedReason !== "fulltime" &&
                    !(terminal.endedReason === "wo" && terminal.botDelivery.kind === "wo")
                        ? { botDelivery: undefined }
                        : {}),
                    ...(terminal.overview && !terminal.competition
                        ? { overview: { ...terminal.overview, ready: !terminal.clubFixture } }
                        : {}),
                } as unknown as Prisma.InputJsonValue;
            }
            const stored = readStreetRecord(row.state, `street:${uuid}`);
            const patched = readStreetRecord(patch.state);
            const previous = stored?.narration?.assignments ?? {};
            const next = patched?.narration?.assignments ?? previous;
            const newNarrators = Object.entries(next)
                .filter(([npc, controller]) => previous[npc] !== controller)
                .map(([, controller]) => controller);
            const players =
                status === "lobby" && (patch.homePlayers || patch.awayPlayers || patch.status === "live")
                    ? [
                          ...(Array.isArray(patch.homePlayers) ? patch.homePlayers : row.homePlayers),
                          ...(Array.isArray(patch.awayPlayers) ? patch.awayPlayers : row.awayPlayers),
                      ]
                    : [];
            const oldInvited = stored?.invited ?? {};
            const newInvited = status === "lobby" ? Object.keys(patched?.invited ?? {}).filter((id) => !(id in oldInvited)) : [];
            if (players.length || newNarrators.length || newInvited.length)
                await assertFreeForMatch(tx, [...players, ...newNarrators, ...newInvited], uuid);
            const changed = await tx.dreemyrp_street_matches.updateMany({ where: { uuid, status, updatedAt: row.updatedAt }, data: patch });
            if (!changed.count) return null;
            return { ok: true as const, previous: row, patch };
        });
        if (!result) continue;
        if (!result.ok) return result;
        const { previous: row, patch } = result;
        if (readStreetRecord(row.state, `street:${uuid}`)?.clubFixture && patch.status === "done") {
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
    return { ok: false, error: "Muitas ações ao mesmo tempo. Tente de novo." };
}

function activeWindow(now = Date.now()): Prisma.dreemyrp_street_matchesWhereInput {
    return {
        OR: [{ status: "lobby", createdAt: { gt: new Date(now - STREET_LOBBY_MS) } }, { status: "live" }],
    };
}

export async function streetMatchesForUser(client: DreemyClient, discordId: string, excludeUuid?: string): Promise<StreetMatchRow[]> {
    const rows = await client.prisma.dreemyrp_street_matches.findMany({
        where: { AND: [activeWindow(), excludeUuid ? { uuid: { not: excludeUuid } } : {}] },
    });
    return rows.filter((row) => row.uuid !== excludeUuid && reservesPlayer(row, discordId));
}

export async function liveStreetMatchFor(client: DreemyClient, discordId: string): Promise<StreetMatchRow | null> {
    const rows = await client.prisma.dreemyrp_street_matches.findMany({
        where: { status: "live" },
    });
    return rows.find((row) => reservesPlayer(row, discordId)) ?? null;
}

export async function hasOfficialLive(client: DreemyClient, discordId: string): Promise<boolean> {
    const member = await client.prisma.dreemyrp_members.findFirst({ where: { discordId, leftAt: null } });
    if (!member) return false;
    const fixture = await client.prisma.dreemyrp_fixtures.findFirst({ where: { clubId: member.clubId, status: "live" } });
    return Boolean(fixture);
}

export async function busyElsewhere(client: DreemyClient, discordId: string, excludeUuid?: string): Promise<boolean> {
    return Boolean(await blockingParticipation(client.prisma, [discordId], excludeUuid));
}

export function lobbyExpired(row: StreetMatchRow, now = Date.now()): boolean {
    return row.status === "lobby" && now - row.createdAt.getTime() >= STREET_LOBBY_MS;
}

export function lobbyState(row: StreetMatchRow): StreetLobbyState {
    const state = readStreetRecord(row.state, `street:${row.uuid}`);
    return {
        ready: state?.ready ?? { home: false, away: false },
        invited: state?.invited ?? {},
        narration: state?.narration,
        guildId: state?.guildId,
        opponentMode: state?.opponentMode,
    };
}

export function streetStateOf(row: StreetMatchRow): StreetMatchState | null {
    return readStreetState(row.state, `street:${row.uuid}`);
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
    const state = readStreetRecord(row.state, `street:${row.uuid}`);
    const expected = state?.guildId ?? state?.competition?.guildId ?? state?.overviewContext?.guildId;
    if (expected) return expected === guildId;
    if (!row.channelId) return false;
    const channel = await client.channels.fetch(row.channelId).catch(() => null);
    return !!channel && "guildId" in channel && channel.guildId === guildId;
}
