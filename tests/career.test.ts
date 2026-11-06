import type { PrismaClient } from "@prisma/client";
import { applyDribble, applyPass, applyShot } from "../src/rp/engine";
import { newOverview } from "../src/rp/matchOverview";
import { emptyDice, streetKickoffState, type MatchState, type SheetView } from "../src/rp/types";
import { aggregateCareer, playerCareer, emptyCareerLine, freezePlayerActions, type Career } from "../src/competitions/career";
import { careerEmbed, careerNavigation, careerPercent, careerYears } from "../src/rp/careerUi";
import type { FixtureLineup } from "../src/competitions/settlement";

const a: SheetView = { id: "a", discordId: "a", position: "mc", dice: emptyDice(20), fintas: 5, skillId: null, trained: [] };
const b: SheetView = { ...a, id: "b", discordId: "b", position: "ca" };
const defender: SheetView = { ...a, id: "d", discordId: "d", position: "zag" };
const keeper: SheetView = { ...a, id: "gk", discordId: "gk", position: "gk" };
const npcKeeper: SheetView = { ...keeper, id: "npc:away:0", discordId: "npc:away:0" };
const actor = (s: SheetView) => ({ kind: "sheet" as const, sheetId: s.id, controllerId: s.discordId });
const base = () => ({ ...streetKickoffState("m", "a", "d", ["a", "b"], ["d", "gk"], 3), deadBall: null, ballHolder: actor(a) });
const draws =
    (...samples: number[]) =>
    () => {
        const sample = samples.shift();
        if (sample === undefined) throw new Error("Unexpected roll");
        return sample;
    };
const stateOf = (result: ReturnType<typeof applyPass>): MatchState => {
    if (!result.ok) throw new Error(result.error);
    return result.state;
};

it("counts passes, contested duels and keeper saves for each human player", () => {
    const passed = stateOf(applyPass(base(), a, "short", actor(b), draws(0.99, 0.4), defender));
    expect(passed.overview!.players!.a).toMatchObject({ passes: 1, completedPasses: 1 });
    expect(passed.overview!.players!.d).toMatchObject({ tackles: 1, wonTackles: 0 });

    let dribbling: MatchState = { ...base(), sector: 5, phase: "await_dribble", overview: newOverview(), ballHolder: actor(b) };
    dribbling = stateOf(applyDribble(dribbling, b, "avancar", draws(0.99, 0.4), defender));
    expect(dribbling.overview!.players!.b).toMatchObject({ dribbles: 1, wonDribbles: 1 });

    const saved = stateOf(applyShot({ ...base(), sector: 6, ballHolder: actor(b) }, b, false, false, draws(0.5, 0.99), keeper));
    expect(saved.humanGoals).toBe(0);
    expect(saved.overview!.players!.b.shots).toBe(1);
    expect(saved.overview!.players!.gk).toMatchObject({ shotsFaced: 1, saves: 1 });
});

it("never creates statistics for NPC players", () => {
    const scored = stateOf(applyShot({ ...base(), sector: 6, ballHolder: actor(b) }, b, false, false, draws(0.99, 0.3), npcKeeper));
    expect(Object.keys(scored.overview!.players!)).toEqual(["b"]);
});

const lineup = (home: SheetView[], away: SheetView[]): FixtureLineup => ({
    home: { captain: home[0].discordId, players: home.map((s) => s.discordId), sheets: home, resting: [], ready: true, clubId: null },
    away: { captain: away[0].discordId, players: away.map((s) => s.discordId), sheets: away, resting: [], ready: true, clubId: null },
});

it("freezes only escalated humans from the matching fixture", () => {
    const state = { ...base(), competition: { fixtureId: "f1" } } as unknown as MatchState;
    state.overview = { ...newOverview(), players: { a: { ...newLine(), passes: 3 }, x: { ...newLine(), passes: 9 } } };
    expect(freezePlayerActions(state, "f1", lineup([a], [keeper]))!.players).toEqual({ a: { ...newLine(), passes: 3 } });
    expect(freezePlayerActions(state, "other", lineup([a], [keeper]))).toBeUndefined();
});

function newLine() {
    return { passes: 0, completedPasses: 0, shots: 0, dribbles: 0, wonDribbles: 0, tackles: 0, wonTackles: 0, shotsFaced: 0, saves: 0 };
}

it("aggregates official results per season with clean sheets for keepers and centre-backs", () => {
    const editions = [
        { uuid: "e2", name: "Brasileirão", season: "2027" },
        { uuid: "e1", name: "Brasileirão", season: "2026" },
    ];
    const fixture = (uuid: string, editionId: string, homeGoals: number, awayGoals: number, l: FixtureLineup) => ({
        uuid,
        editionId,
        homeId: "h",
        awayId: "w",
        homeGoals,
        awayGoals,
        revision: 1,
        lineup: l,
    });
    const fixtures = [
        fixture("f1", "e1", 2, 0, lineup([b, keeper], [defender])),
        fixture("f2", "e1", 1, 1, lineup([b], [defender])),
        fixture("f3", "e2", 0, 3, lineup([defender], [keeper])),
    ];
    const results = [
        {
            fixtureId: "f1",
            revision: 1,
            result: {
                homeGoals: 2,
                awayGoals: 0,
                playerStatistics: {
                    version: 1,
                    coverage: "complete",
                    players: [{ discordId: "gk", side: "home", goals: 0, assists: 0 }],
                },
                playerActions: { version: 1, players: { gk: { ...newLine(), shotsFaced: 4, saves: 3 } } },
            },
        },
    ];
    const keeperCareer = aggregateCareer("gk", editions, fixtures, results);
    expect(keeperCareer.total).toMatchObject({ games: 2, wins: 2, cleanSheets: 2, shotsFaced: 4, saves: 3, goalkeeper: true });
    expect(keeperCareer.seasons.map((s) => [s.season, s.line.games])).toEqual([
        ["2027", 1],
        ["2026", 1],
    ]);
    const striker = aggregateCareer("b", editions, fixtures, results);
    expect(striker.total).toMatchObject({ games: 2, wins: 1, draws: 1, losses: 0, cleanSheets: 0, defensive: false });
    const back = aggregateCareer("d", editions, fixtures, results);
    expect(back.total).toMatchObject({ games: 3, wins: 0, draws: 1, losses: 2, cleanSheets: 0, defensive: true });
});

it("ignores fixtures without a recorded score and players not escalated", () => {
    const fixtures = [{ uuid: "f", editionId: "e", homeId: "h", awayId: "w", homeGoals: null, awayGoals: null, revision: 1, lineup: {} }];
    expect(aggregateCareer("a", [{ uuid: "e", name: "Liga", season: "1" }], fixtures, []).total.games).toBe(0);
});

it("formats percentages with the raw totals and an empty state", () => {
    expect(careerPercent(3, 4)).toBe("75% (3/4)");
    expect(careerPercent(1, 1)).toBe("100% (1/1)");
    expect(careerPercent(0, 0)).toBe("— (0/0)");
    const user = { username: "Christ", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };
    const empty = careerEmbed(user, aggregateCareer("a", [], [], []));
    expect(empty.data.description).toContain("Nenhum jogo oficial");
});

it("opens the newest year and keeps other years and lifetime totals on separate pages", () => {
    const user = { username: "Christ", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };
    const line = (games: number, goals: number) => ({ ...emptyCareerLine(), games, goals });
    const career: Career = {
        total: line(10, 8),
        seasons: [
            { editionId: "old", name: "Liga antiga", season: "2025", line: line(4, 5) },
            { editionId: "cup", name: "Copa", season: "2026", line: line(2, 1) },
            { editionId: "league", name: "Liga", season: "2026", line: line(4, 2) },
        ],
    };
    expect(careerYears(career)).toEqual(["2026", "2025"]);
    const current = careerEmbed(user, career).toJSON();
    expect(current.description).toContain("Temporada 2026");
    expect(current.description).toContain("**Jogos:** 6");
    expect(current.description).toContain("**Gols:** 3");
    expect(current.description).not.toContain("2025");
    expect(current.fields?.[0].name).toBe("Títulos");
    expect(careerEmbed(user, career, "2025").data.description).toContain("**Jogos:** 4");
    const total = careerEmbed(user, career, null).data.description;
    expect(total).toContain("Total da carreira");
    expect(total).toContain("**Jogos:** 10");
    expect(total).not.toContain("Temporada 2026");
});

it("only shows arrows when a newer or older season exists, including histories over ten years", () => {
    const career: Career = {
        total: emptyCareerLine(),
        seasons: Array.from({ length: 12 }, (_, i) => ({
            editionId: `${i}`,
            name: "Liga",
            season: `${2026 - i}`,
            line: emptyCareerLine(),
        })),
    };
    const ids = { newer: "newer", total: "total", older: "older" };
    const labels = (page: string | null) =>
        careerNavigation(career, page, ids).components.map((button) => ("label" in button.data ? button.data.label : undefined));
    expect(labels("2026")).toEqual(["Total", "→"]);
    expect(labels("2025")).toEqual(["Total", "←", "→"]);
    expect(labels("2015")).toEqual(["Total", "←"]);
    expect(labels(null)).toEqual(["Temporada atual"]);
    expect(careerNavigation({ total: emptyCareerLine(), seasons: [] }, null, ids).components[0].data.disabled).toBe(true);
});

it("personalizes the viewed player and separates historical clubs and titles by season", () => {
    const user = { username: "Jogador", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };
    const line = { ...emptyCareerLine(), games: 2, saves: 8, wonTackles: 4 };
    const career: Career = {
        total: line,
        identity: { position: "gk", club: "Atual", look: { embedColor: 0x123456, bannerUrl: "https://example.com/banner.png" } },
        seasons: [
            { editionId: "new", name: "Copa nova", season: "2026", line, clubs: ["Atual"], positions: ["gk"] },
            {
                editionId: "old",
                name: "Liga antiga",
                season: "2025",
                line,
                clubs: ["Anterior", "Campeão"],
                positions: ["zag"],
                champion: "Campeão",
            },
        ],
    };
    const label = (name: string) => `:${name}:`;
    const old = careerEmbed(user, career, "2025", label).toJSON();
    expect(old.color).toBe(0x123456);
    expect(old.image?.url).toBe("https://example.com/banner.png");
    expect(old.title).toContain("Jogador · Zagueiro · Anterior/Campeão");
    expect(old.description).toContain(":Anterior:/:Campeão:");
    expect(old.description).not.toContain(":Atual:");
    expect(old.description).not.toContain("Destaque");
    expect(old.fields?.[0].value).toContain("Liga antiga");
    const current = careerEmbed(user, career, "2026", label).toJSON();
    expect(current.title).toBe("Jogador · Goleiro · Atual");
    expect(current.description).not.toContain("Seu clube");
    expect(current.description).not.toContain("Destaque");
    expect(current.fields?.[0].value).not.toContain("Liga antiga");
    expect(careerEmbed(user, career, null, label).toJSON().fields?.[0].value).toContain("2025");
});

it.each(["closed", "open", "review"])("awards only confirmed titles to players who represented the champion (%s)", async (status) => {
    const game = {
        uuid: "f",
        editionId: "e",
        homeId: "h",
        awayId: "w",
        homeGoals: 2,
        awayGoals: 0,
        revision: 1,
        stage: 1,
        tieId: "final",
        leg: 1,
        status: "done",
        winnerId: "h",
        lineup: { home: { sheets: [a] }, away: { sheets: [b] } },
    };
    const db = {
        dreemycompetitions_editions: {
            findMany: jest
                .fn()
                .mockResolvedValue([{ uuid: "e", name: "Copa", season: "2026", status, format: "cup", stage: 1, config: {} }]),
        },
        dreemycompetitions_fixtures: { findMany: jest.fn().mockResolvedValue([game]) },
        dreemycompetitions_results: { findMany: jest.fn().mockResolvedValue([]) },
        dreemycompetitions_participants: {
            findMany: jest.fn().mockResolvedValue([
                { uuid: "h", editionId: "e", name: "Campeão", seed: 1 },
                { uuid: "w", editionId: "e", name: "Vice", seed: 2 },
            ]),
        },
        dreemyrp_sheets: { findUnique: jest.fn(async ({ where }) => ({ uuid: where.discordId, skillId: "muralha" })) },
        dreemyrp_members: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaClient;
    const winner = await playerCareer(db, "guild", "a");
    expect(winner.seasons[0].clubs).toEqual(["Campeão"]);
    expect(winner.seasons[0].champion).toBe(status === "closed" ? "Campeão" : undefined);
    const runner = await playerCareer(db, "guild", "b");
    expect(runner.seasons[0].champion).toBeUndefined();
});

it("uses the registered player name instead of the Discord username in the hero", () => {
    const user = { username: "conta_discord", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };
    const career: Career = {
        total: emptyCareerLine(),
        seasons: [],
        identity: { name: "Thiago Silva", position: "gk", club: "Fluminense" },
    };
    const embed = careerEmbed(user, career).toJSON();
    expect(embed.title).toBe("Thiago Silva · Goleiro · Fluminense");
    expect(embed.author).toBeUndefined();
    expect(embed.description).toBe("Nenhum jogo oficial disputado.");
});

it.each([
    ["gk", ["Defesas (goleiro)", "Jogos sem sofrer gol"], ["Conversão", "Dribles vencidos", "Precisão de passe", "Desarmes certos"]],
    ["zag", ["Desarmes certos", "Jogos sem sofrer gol"], ["Defesas (goleiro)", "Conversão", "Dribles vencidos", "Precisão de passe"]],
    ["mc", ["Precisão de passe"], ["Defesas (goleiro)", "Conversão", "Jogos sem sofrer gol", "Desarmes certos"]],
    [
        "p",
        ["Precisão de passe", "Conversão", "Dribles vencidos", "Gols por jogo"],
        ["Defesas (goleiro)", "Desarmes certos", "Jogos sem sofrer gol"],
    ],
    [
        "ca",
        ["Precisão de passe", "Conversão", "Dribles vencidos", "Gols por jogo"],
        ["Defesas (goleiro)", "Desarmes certos", "Jogos sem sofrer gol"],
    ],
] as const)("keeps goals and assists while showing relevant statistics for %s", (position, visible, hidden) => {
    const user = { username: "Jogador", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };
    const line = { ...emptyCareerLine(), games: 3, goals: 1, assists: 2 };
    const career: Career = { total: line, seasons: [{ editionId: "e", name: "Liga", season: "2026", line, positions: [position] }] };
    const description = careerEmbed(user, career).data.description!;
    expect(description).toContain("**Gols:** 1 · **Assistências:** 2");
    for (const label of visible) expect(description).toContain(label);
    for (const label of hidden) expect(description).not.toContain(label);
});

it("shows identical metrics for wings and centre-forwards", () => {
    const user = { username: "Jogador", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" };
    const line = { ...emptyCareerLine(), games: 1 };
    const render = (position: string) =>
        careerEmbed(user, { total: line, seasons: [{ editionId: "e", name: "Liga", season: "2026", line, positions: [position] }] }).data
            .description;
    expect(render("p")).toBe(render("ca"));
});

it("does not mix two characters who used the same Discord account", () => {
    const other = { ...a, id: "other-sheet" };
    const game = (uuid: string, sheet: SheetView, homeGoals: number) => ({
        uuid,
        editionId: "e",
        homeId: "h",
        awayId: "w",
        homeGoals,
        awayGoals: 1,
        revision: 1,
        lineup: { home: { sheets: [sheet] } },
    });
    const games = [game("old", a, 3), game("new", other, 0)];
    const editions = [{ uuid: "e", name: "Copa", season: "2026" }];
    expect(aggregateCareer("a", editions, games, [], a.id).total).toMatchObject({ games: 1, wins: 1, losses: 0 });
    expect(aggregateCareer("a", editions, games, [], other.id).total).toMatchObject({ games: 1, wins: 0, losses: 1 });
});
