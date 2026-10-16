import type { dreemycompetitions_fixtures as Fixture, dreemycompetitions_participants as Participant } from "@prisma/client";
import type { CompetitionConfig } from "./config";
export type Standing = {
    team: Participant;
    position: number;
    pts: number;
    played: number;
    won: number;
    drawn: number;
    lost: number;
    gf: number;
    ga: number;
    gd: number;
    unresolved: boolean;
};
export const completed = (f: Fixture) => ["done", "wo"].includes(f.status);
export function standings(teams: Participant[], games: Fixture[], config: CompetitionConfig): Standing[] {
    const rows = teams.map((team) => ({
        team,
        position: 0,
        pts: 0,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        gf: 0,
        ga: 0,
        gd: 0,
        unresolved: false,
    }));
    const byId = new Map(rows.map((r) => [r.team.uuid, r]));
    for (const f of games.filter(completed)) {
        if (f.homeId === f.awayId || f.homeGoals === null || f.awayGoals === null) continue;
        const home = byId.get(f.homeId),
            away = byId.get(f.awayId);
        if (!home || !away) continue;
        for (const [row, gf, ga] of [
            [home, f.homeGoals, f.awayGoals],
            [away, f.awayGoals, f.homeGoals],
        ] as const) {
            row.played++;
            row.gf += gf;
            row.ga += ga;
            row.gd = row.gf - row.ga;
            if (gf > ga) {
                row.won++;
                row.pts += 3;
            } else if (gf === ga) {
                row.drawn++;
                row.pts++;
            } else row.lost++;
        }
    }
    const sporting = (a: Standing, b: Standing) =>
        b.pts - a.pts || (config.tieCriteria ?? ["won", "gd", "gf"]).reduce((difference, key) => difference || b[key] - a[key], 0);
    const order = new Map(config.tieBreakOrder.map((id, i) => [id, i]));
    rows.sort((a, b) => sporting(a, b) || (order.get(a.team.uuid) ?? 999) - (order.get(b.team.uuid) ?? 999) || a.team.seed - b.team.seed);
    rows.forEach((row, i) => {
        row.position = i + 1;
        row.unresolved = rows.some(
            (other) => other !== row && sporting(other, row) === 0 && (!order.has(other.team.uuid) || !order.has(row.team.uuid)),
        );
    });
    return rows;
}
export function tableGroups(teams: Participant[], games: Fixture[], config: CompetitionConfig): Standing[][] {
    return [...new Set(teams.map((t) => t.group))]
        .sort((a, b) => a - b)
        .map((group) =>
            standings(
                teams.filter((t) => t.group === group),
                games.filter((f) => f.group === group),
                config,
            ),
        );
}
