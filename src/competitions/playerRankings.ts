import type { PrismaClient } from "@prisma/client";
import type { MatchState, StreetMatchState, StreetSide } from "../rp/types";
import { snapshot } from "./service";
import { readMatchResult } from "./json";
import { readStreetState } from "../rp/stateJson";

export type PlayerStatistics = {
    version: 1;
    coverage: "complete" | "partial" | "unavailable";
    players: { discordId: string; side: StreetSide; goals: number; assists: number }[];
};
export const unavailableStatistics = (): PlayerStatistics => ({ version: 1, coverage: "unavailable", players: [] });
const human = (id: unknown): id is string => typeof id === "string" && id.length > 0 && !id.startsWith("npc:");
type Score = { homeGoals: number; awayGoals: number };
export function freezePlayerStatistics(state: MatchState | undefined, fixtureId: string, score: Score): PlayerStatistics {
    if (
        !state?.overview ||
        state.competition?.fixtureId !== fixtureId ||
        state.humanGoals !== score.homeGoals ||
        state.npcGoals !== score.awayGoals ||
        !("homePlayers" in state) ||
        !("awayPlayers" in state)
    )
        return unavailableStatistics();
    const match = state as StreetMatchState;
    const rows = new Map<string, PlayerStatistics["players"][number]>();
    const counts = { home: 0, away: 0 },
        seen = new Set<string>();
    const valid = (id: unknown, side: StreetSide): id is string =>
        human(id) &&
        (side === "home" ? match.homePlayers : match.awayPlayers).includes(id) &&
        !(side === "home" ? match.awayPlayers : match.homePlayers).includes(id);
    const add = (id: string, side: StreetSide, key: "goals" | "assists") => {
        const row = rows.get(id) ?? { discordId: id, side, goals: 0, assists: 0 };
        row[key]++;
        rows.set(id, row);
    };
    for (const event of state.overview.events) {
        if (event.kind !== "goal" || (event.side !== "home" && event.side !== "away")) continue;
        const key = JSON.stringify([event.seq, event.half, event.turn, event.side, event.actorId]);
        if (seen.has(key)) continue;
        seen.add(key);
        counts[event.side]++;
        if (valid(event.actorId, event.side)) add(event.actorId, event.side, "goals");
        // A human can assist an NPC goal; only the NPC's own ranking entry is excluded.
        if (event.assistId !== event.actorId && valid(event.assistId, event.side)) add(event.assistId, event.side, "assists");
    }
    if (counts.home > score.homeGoals || counts.away > score.awayGoals) return unavailableStatistics();
    return {
        version: 1,
        coverage: state.overview.partial || counts.home !== score.homeGoals || counts.away !== score.awayGoals ? "partial" : "complete",
        players: [...rows.values()],
    };
}
export function readPlayerStatistics(value: unknown, score: Score): PlayerStatistics | undefined {
    if (!value || typeof value !== "object") return undefined;
    const stats = value as PlayerStatistics;
    if (stats.version !== 1 || !["complete", "partial", "unavailable"].includes(stats.coverage) || !Array.isArray(stats.players))
        return undefined;
    const seen = new Set<string>(),
        sums = { home: { goals: 0, assists: 0 }, away: { goals: 0, assists: 0 } };
    for (const row of stats.players) {
        if (
            !row ||
            !human(row.discordId) ||
            !["home", "away"].includes(row.side) ||
            seen.has(row.discordId) ||
            ![row.goals, row.assists].every((n) => Number.isSafeInteger(n) && n >= 0)
        )
            return undefined;
        seen.add(row.discordId);
        sums[row.side].goals += row.goals;
        sums[row.side].assists += row.assists;
    }
    if (
        sums.home.goals > score.homeGoals ||
        sums.home.assists > score.homeGoals ||
        sums.away.goals > score.awayGoals ||
        sums.away.assists > score.awayGoals ||
        (stats.coverage === "unavailable" && stats.players.length > 0)
    )
        return undefined;
    return stats;
}
type Fixture = {
    uuid: string;
    editionId: string;
    homeId: string;
    awayId: string;
    status: string;
    revision: number;
    homeGoals: number | null;
    awayGoals: number | null;
};
type Result = { fixtureId: string; revision: number; actorId: string; reason: string; result: unknown };
type Live = { competitionFixtureId: string | null; status: string; state: unknown };
export type RankedPlayer = {
    discordId: string;
    goals: number;
    assists: number;
    clubs: string[];
    provisionalGoals: number;
    provisionalAssists: number;
};
export function aggregatePlayerRankings(
    editionId: string,
    games: Fixture[],
    results: Result[],
    lives: Live[],
    teams: { uuid: string; name: string }[],
) {
    const users = new Map<string, RankedPlayer>(),
        names = new Map(teams.map((t) => [t.uuid, t.name]));
    const liveMap = new Map(lives.map((l) => [l.competitionFixtureId, l]));
    const revisions = new Map(results.map((r) => [`${r.fixtureId}:${r.revision}`, r]));
    let unavailable = 0,
        partial = 0,
        inProgress = 0;
    const seen = new Set<string>();
    for (const game of games) {
        if (seen.has(game.uuid) || game.editionId !== editionId || game.homeId === game.awayId || !["done", "live"].includes(game.status))
            continue;
        seen.add(game.uuid);
        const row = liveMap.get(game.uuid),
            state = readStreetState(row?.state, `fixture:${game.uuid}`) ?? undefined;
        let stats: PlayerStatistics | undefined;
        if (game.status === "live") {
            if (
                row?.status !== "live" ||
                !state ||
                !["open", "await_control", "await_dribble", "dead", "penalties", "ended"].includes(state.phase)
            )
                continue;
            stats = freezePlayerStatistics(state, game.uuid, { homeGoals: state.humanGoals, awayGoals: state.npcGoals });
            inProgress++;
        } else {
            const result = revisions.get(`${game.uuid}:${game.revision}`);
            const raw = readMatchResult(result?.result, `fixture:${game.uuid}`);
            const score = { homeGoals: game.homeGoals ?? 0, awayGoals: game.awayGoals ?? 0 };
            if (raw?.homeGoals === game.homeGoals && raw?.awayGoals === game.awayGoals) {
                if (Object.hasOwn(raw, "playerStatistics")) stats = readPlayerStatistics(raw.playerStatistics, score);
                // Backfill only proven played results, never a score entered/simulated by staff.
                else if (
                    result?.actorId === "system" &&
                    result.reason === "Partida oficial disputada." &&
                    row?.status === "done" &&
                    state?.phase === "ended"
                )
                    stats = freezePlayerStatistics(state, game.uuid, score);
            }
        }
        if (!stats || stats.coverage === "unavailable") {
            if (game.status === "done") unavailable++;
            continue;
        }
        if (stats.coverage === "partial") partial++;
        for (const entry of stats.players) {
            const current = users.get(entry.discordId) ?? {
                discordId: entry.discordId,
                goals: 0,
                assists: 0,
                clubs: [],
                provisionalGoals: 0,
                provisionalAssists: 0,
            };
            current.goals += entry.goals;
            current.assists += entry.assists;
            if (game.status === "live") {
                current.provisionalGoals += entry.goals;
                current.provisionalAssists += entry.assists;
            }
            const club = names.get(entry.side === "home" ? game.homeId : game.awayId) ?? "Clube";
            if (!current.clubs.includes(club)) current.clubs.push(club);
            users.set(entry.discordId, current);
        }
    }
    return { players: [...users.values()], unavailable, partial, inProgress };
}
export function orderedPlayers(players: RankedPlayer[], metric: "goals" | "assists") {
    let previous = -1,
        rank = 0;
    return players
        .filter((p) => p[metric] > 0)
        .sort((a, b) => b[metric] - a[metric] || a.discordId.localeCompare(b.discordId))
        .map((player, i) => {
            if (player[metric] !== previous) rank = i + 1;
            previous = player[metric];
            return { ...player, rank };
        });
}
export async function competitionPlayerRankings(db: PrismaClient, editionId: string, guildId: string) {
    const data = await snapshot(db, editionId, guildId);
    if (["draft", "cancelled"].includes(data.edition.status)) throw new Error("Escolha uma edição publicada e válida.");
    const ids = data.games.filter((g) => ["done", "live"].includes(g.status)).map((g) => g.uuid);
    if (!ids.length) return { players: [] as RankedPlayer[], unavailable: 0, partial: 0, inProgress: 0 };
    const results = await db.dreemycompetitions_results.findMany({
        where: { OR: data.games.filter((g) => g.status === "done").map((g) => ({ fixtureId: g.uuid, revision: g.revision })) },
    });
    const legacy = new Set(
        results
            .filter(
                (r) =>
                    r.actorId === "system" &&
                    r.reason === "Partida oficial disputada." &&
                    !Object.hasOwn(readMatchResult(r.result, `fixture:${r.fixtureId}`) ?? {}, "playerStatistics"),
            )
            .map((r) => r.fixtureId),
    );
    const needed = data.games.filter((g) => g.status === "live" || legacy.has(g.uuid)).map((g) => g.uuid);
    const lives = needed.length
        ? await db.dreemyrp_street_matches.findMany({
              where: { competitionFixtureId: { in: needed } },
              select: { competitionFixtureId: true, status: true, state: true },
          })
        : [];
    return aggregatePlayerRankings(editionId, data.games, results, lives, data.teams);
}
