import { sheetNationality, nationalityLabel } from "../config/nationalities";
import type { PrismaClient } from "@prisma/client";
import { sheetPlayerName } from "../rp/sheetIdentity";
import { finalPositions } from "./service";
import { parseSheetLook, type SheetLook } from "../rp/sheetLook";
import { emptyPlayerActions } from "../rp/matchOverview";
import type { MatchState, PlayerActionStatistics, StreetSide } from "../rp/types";
import { readPlayerStatistics } from "./playerRankings";
import type { FixtureLineup } from "./settlement";
import { readLineup, readMatchResult } from "./json";

export type PlayerActions = { version: 1; players: Record<string, PlayerActionStatistics> };
export type CareerLine = PlayerActionStatistics & {
    games: number;
    wins: number;
    draws: number;
    losses: number;
    goals: number;
    assists: number;
    cleanSheets: number;
    /** Played at least once as goalkeeper or centre-back. */
    defensive: boolean;
    goalkeeper: boolean;
};
export type CareerSeason = {
    editionId: string;
    name: string;
    season: string;
    line: CareerLine;
    clubs?: string[];
    positions?: string[];
    champion?: string;
};
export type Career = {
    total: CareerLine;
    seasons: CareerSeason[];
    identity?: { nationality?: string; name?: string; position?: string; club?: string; look?: SheetLook };
};

const ACTION_KEYS = Object.keys(emptyPlayerActions()) as (keyof PlayerActionStatistics)[];
const CLEAN_SHEET_POSITIONS = new Set(["gk", "zag"]);

export const emptyCareerLine = (): CareerLine => ({
    ...emptyPlayerActions(),
    games: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goals: 0,
    assists: 0,
    cleanSheets: 0,
    defensive: false,
    goalkeeper: false,
});

function lineupIds(lineup: FixtureLineup | null | undefined): Set<string> {
    return new Set([...(lineup?.home?.sheets ?? []), ...(lineup?.away?.sheets ?? [])].map((s) => s.discordId));
}

export function freezePlayerActions(state: MatchState | undefined, fixtureId: string, lineup: FixtureLineup): PlayerActions | undefined {
    const players = state?.overview?.players;
    if (!players || state.competition?.fixtureId !== fixtureId) return undefined;
    const allowed = lineupIds(lineup);
    const frozen: PlayerActions["players"] = {};
    for (const [id, line] of Object.entries(players)) if (allowed.has(id)) frozen[id] = { ...emptyPlayerActions(), ...line };
    return { version: 1, players: frozen };
}

export function readPlayerActions(value: unknown): PlayerActions | undefined {
    if (!value || typeof value !== "object") return undefined;
    const stats = value as PlayerActions;
    if (stats.version !== 1 || !stats.players || typeof stats.players !== "object") return undefined;
    for (const line of Object.values(stats.players))
        if (!line || !ACTION_KEYS.every((key) => Number.isSafeInteger(line[key] ?? 0) && (line[key] ?? 0) >= 0)) return undefined;
    return stats;
}

function add(target: CareerLine, source: CareerLine): void {
    for (const key of [...ACTION_KEYS, "games", "wins", "draws", "losses", "goals", "assists", "cleanSheets"] as const)
        target[key] += source[key];
    target.defensive ||= source.defensive;
    target.goalkeeper ||= source.goalkeeper;
}

type CareerFixture = {
    uuid: string;
    editionId: string;
    homeId: string;
    awayId: string;
    homeGoals: number | null;
    awayGoals: number | null;
    revision: number;
    lineup: unknown;
};
type CareerEdition = { uuid: string; name: string; season: string };

/** Only played official fixtures count; W.O. and shootout kicks never reach this aggregation. */
export function aggregateCareer(
    discordId: string,
    editions: CareerEdition[],
    fixtures: CareerFixture[],
    results: { fixtureId: string; revision: number; result: unknown }[],
    sheetId?: string,
): Career {
    const byRevision = new Map(results.map((r) => [`${r.fixtureId}:${r.revision}`, r.result]));
    const seasons = new Map<string, CareerLine>();
    const clubs = new Map<string, Set<string>>();
    const positions = new Map<string, Set<string>>();
    for (const fixture of fixtures) {
        if (fixture.homeId === fixture.awayId || fixture.homeGoals === null || fixture.awayGoals === null) continue;
        const lineup = readLineup(fixture.lineup, `fixture:${fixture.uuid}`);
        const matchesSheet = (s: { id: string; discordId: string }) => s.discordId === discordId && (!sheetId || s.id === sheetId);
        const side: StreetSide | null = lineup.home?.sheets.some(matchesSheet)
            ? "home"
            : lineup.away?.sheets.some(matchesSheet)
              ? "away"
              : null;
        const sheet = side ? lineup[side]?.sheets.find(matchesSheet) : undefined;
        if (!side || !sheet) continue;
        const teamId = side === "home" ? fixture.homeId : fixture.awayId;
        clubs.set(fixture.editionId, (clubs.get(fixture.editionId) ?? new Set()).add(teamId));
        positions.set(fixture.editionId, (positions.get(fixture.editionId) ?? new Set()).add(sheet.position));
        const scored = side === "home" ? fixture.homeGoals : fixture.awayGoals;
        const conceded = side === "home" ? fixture.awayGoals : fixture.homeGoals;
        const line = emptyCareerLine();
        line.games = 1;
        if (scored > conceded) line.wins = 1;
        else if (scored < conceded) line.losses = 1;
        else line.draws = 1;
        if (CLEAN_SHEET_POSITIONS.has(sheet.position)) {
            line.defensive = true;
            if (conceded === 0) line.cleanSheets = 1;
        }
        line.goalkeeper = sheet.position === "gk";
        const raw = readMatchResult(byRevision.get(`${fixture.uuid}:${fixture.revision}`), `fixture:${fixture.uuid}`);
        if (raw && raw.homeGoals === fixture.homeGoals && raw.awayGoals === fixture.awayGoals) {
            const goals = readPlayerStatistics(raw.playerStatistics, { homeGoals: fixture.homeGoals, awayGoals: fixture.awayGoals });
            const mine = goals?.players.find((p) => p.discordId === discordId);
            if (mine) {
                line.goals = mine.goals;
                line.assists = mine.assists;
            }
        }
        const actions = readPlayerActions(raw?.playerActions)?.players[discordId];
        if (actions) for (const key of ACTION_KEYS) line[key] = actions[key] ?? 0;
        const season = seasons.get(fixture.editionId) ?? emptyCareerLine();
        add(season, line);
        seasons.set(fixture.editionId, season);
    }
    const total = emptyCareerLine();
    const list: CareerSeason[] = [];
    for (const edition of editions) {
        const line = seasons.get(edition.uuid);
        if (!line) continue;
        add(total, line);
        list.push({
            editionId: edition.uuid,
            name: edition.name,
            season: edition.season,
            line,
            clubs: [...(clubs.get(edition.uuid) ?? [])],
            positions: [...(positions.get(edition.uuid) ?? [])],
        });
    }
    return { total, seasons: list };
}

export async function careerBySheet(db: PrismaClient, guildId: string, discordId: string, sheetId: string): Promise<Career> {
    const editions = await db.dreemycompetitions_editions.findMany({
        where: { guildId, status: { notIn: ["draft", "cancelled"] } },
        orderBy: { createdAt: "desc" },
    });

    const fixtures = (
        await db.dreemycompetitions_fixtures.findMany({
            where: { editionId: { in: editions.map((e) => e.uuid) }, status: "done" },
            select: {
                uuid: true,
                editionId: true,
                homeId: true,
                awayId: true,
                homeGoals: true,
                awayGoals: true,
                revision: true,
                lineup: true,
            },
        })
    ).filter((f) => {
        const lineup = readLineup(f.lineup, `fixture:${f.uuid}`);
        return [...(lineup.home?.sheets ?? []), ...(lineup.away?.sheets ?? [])].some((s) => s.discordId === discordId && s.id === sheetId);
    });
    const results = fixtures.length
        ? await db.dreemycompetitions_results.findMany({
              where: { OR: fixtures.map((f) => ({ fixtureId: f.uuid, revision: f.revision })) },
              select: { fixtureId: true, revision: true, result: true },
          })
        : [];
    const career = aggregateCareer(discordId, editions, fixtures, results, sheetId);
    const participants = await db.dreemycompetitions_participants.findMany({ where: { editionId: { in: editions.map((e) => e.uuid) } } });
    const closed = editions.filter((e) => e.status === "closed");
    const games = closed.length
        ? await db.dreemycompetitions_fixtures.findMany({ where: { editionId: { in: closed.map((e) => e.uuid) } } })
        : [];
    for (const season of career.seasons) {
        const playedFor = season.clubs ?? [];
        const e = closed.find((e) => e.uuid === season.editionId);
        if (e) {
            const champion = finalPositions(
                e,
                participants.filter((t) => t.editionId === e.uuid),
                games.filter((f) => f.editionId === e.uuid),
            )[0];
            if (champion && playedFor.includes(champion.uuid)) season.champion = champion.name;
        }
        season.clubs = playedFor.map((id) => participants.find((t) => t.uuid === id)?.name).filter((name): name is string => Boolean(name));
    }
    return career;
}

export async function playerCareer(db: PrismaClient, guildId: string, discordId: string): Promise<Career> {
    const sheet = await db.dreemyrp_sheets.findUnique({ where: { discordId } });
    if (!sheet?.skillId) return { total: emptyCareerLine(), seasons: [] };
    const career = await careerBySheet(db, guildId, discordId, sheet.uuid);
    const member = await db.dreemyrp_members.findFirst({ where: { discordId, leftAt: null }, orderBy: { joinedAt: "desc" } });
    const club = member ? await db.dreemyrp_clubs.findUnique({ where: { uuid: member.clubId } }) : null;
    career.identity = {
        nationality: sheet && sheetNationality(sheet.stats) ? nationalityLabel(sheetNationality(sheet.stats)!) : undefined,
        name: sheet ? (sheetPlayerName(sheet.stats) ?? undefined) : undefined,
        position: sheet?.position,
        club: club?.name,
        look: sheet ? parseSheetLook(sheet) : undefined,
    };
    return career;
}
