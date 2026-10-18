import {
    aggregatePlayerRankings,
    competitionPlayerRankings,
    freezePlayerStatistics,
    orderedPlayers,
    readPlayerStatistics,
    unavailableStatistics,
} from "../src/competitions/playerRankings";
import { streetKickoffState, type StreetMatchState } from "../src/rp/types";
import { settleFixture } from "../src/competitions/settlement";

const scorer = "111111111111111111",
    assistant = "222222222222222222",
    rival = "333333333333333333";
function match(id = "f"): StreetMatchState {
    const s = streetKickoffState(id, scorer, rival, [scorer, assistant], [rival], 3);
    s.competition = {
        fixtureId: id,
        guildId: "g",
        homeName: "Flamengo",
        awayName: "Palmeiras",
        npcConst: { home: 3, away: 3 },
        sheets: {},
        decisive: false,
        extraTime: false,
        baseline: { home: 0, away: 0 },
    };
    s.phase = "ended";
    s.humanGoals = 2;
    s.npcGoals = 0;
    s.overview!.events = [
        { seq: 1, half: 1, turn: 1, side: "home", kind: "goal", actorId: scorer, assistId: "npc:home:0" },
        { seq: 2, half: 3, turn: 1, side: "home", kind: "goal", actorId: "npc:home:0", assistId: assistant },
        { seq: 2, half: 4, turn: 1, side: "home", kind: "penaltyGoal", actorId: scorer },
    ];
    return s;
}
const game = (id = "f") => ({
    uuid: id,
    editionId: "e",
    homeId: "h",
    awayId: "a",
    status: "done",
    revision: 1,
    homeGoals: 2,
    awayGoals: 0,
});
const teams = [
    { uuid: "h", name: "Flamengo" },
    { uuid: "a", name: "Palmeiras" },
];
const result = (id = "f", revision = 1, stats = freezePlayerStatistics(match(id), id, { homeGoals: 2, awayGoals: 0 })) => ({
    fixtureId: id,
    revision,
    actorId: "system",
    reason: "Partida oficial disputada.",
    result: { homeGoals: 2, awayGoals: 0, playerStatistics: stats },
});
it("counts humans independently, including an assist to an NPC and extra-time goals, without shootout kicks", () => {
    const stats = freezePlayerStatistics(match(), "f", { homeGoals: 2, awayGoals: 0 });
    expect(stats).toEqual({
        version: 1,
        coverage: "complete",
        players: [
            { discordId: scorer, side: "home", goals: 1, assists: 0 },
            { discordId: assistant, side: "home", goals: 0, assists: 1 },
        ],
    });
    expect(stats.players.some((p) => p.discordId.startsWith("npc:"))).toBe(false);
});
it("counts normal in-game penalties and rejects self/opponent assists", () => {
    const s = match();
    s.overview!.events = [
        { seq: 1, half: 2, turn: 5, kind: "goal", side: "home", actorId: scorer, assistId: scorer },
        { seq: 2, half: 2, turn: 7, kind: "goal", side: "home", actorId: scorer, assistId: rival },
    ];
    expect(freezePlayerStatistics(s, "f", { homeGoals: 2, awayGoals: 0 }).players).toEqual([
        { discordId: scorer, side: "home", goals: 2, assists: 0 },
    ]);
});
it("deduplicates the same event and refuses impossible score/event combinations", () => {
    const s = match();
    s.overview!.events.push(s.overview!.events[0]);
    expect(freezePlayerStatistics(s, "f", { homeGoals: 2, awayGoals: 0 }).players[0].goals).toBe(1);
    s.overview!.events.push({ ...s.overview!.events[0], seq: 99 });
    expect(freezePlayerStatistics(s, "f", { homeGoals: 2, awayGoals: 0 }).coverage).toBe("unavailable");
});
it("uses only the current revision and never doubles totals on repeated reads", () => {
    const games = [game(), game()];
    const stats = aggregatePlayerRankings("e", games, [result(), result("f", 0)], [], teams);
    expect(stats.players.find((p) => p.discordId === scorer)?.goals).toBe(1);
    expect(aggregatePlayerRankings("e", games, [result()], [], teams)).toEqual(stats);
});
it.each(["wo", "cancelled", "scheduled", "lobby"])("excludes %s fixtures, foreign editions and byes", (status) => {
    const games = [
        { ...game(), status },
        { ...game("foreign"), editionId: "other" },
        { ...game("bye"), awayId: "h" },
    ];
    expect(aggregatePlayerRankings("e", games, [result(), result("foreign"), result("bye")], [], teams).players).toEqual([]);
});
it("removes attribution on score corrections instead of falling back to old events", () => {
    const correction = {
        ...result("f", 2, unavailableStatistics()),
        actorId: "staff",
        result: { homeGoals: 3, awayGoals: 0, playerStatistics: unavailableStatistics() },
    };
    const stats = aggregatePlayerRankings(
        "e",
        [{ ...game(), revision: 2, homeGoals: 3 }],
        [result(), correction],
        [{ competitionFixtureId: "f", status: "done", state: match() }],
        teams,
    );
    expect(stats.players).toEqual([]);
    expect(stats.unavailable).toBe(1);
});
it("backfills a proven old played game, but never an administrative result", () => {
    const old = { ...result(), result: { homeGoals: 2, awayGoals: 0 } };
    const lives = [{ competitionFixtureId: "f", status: "done", state: match() }];
    expect(aggregatePlayerRankings("e", [game()], [old], lives, teams).players).toHaveLength(2);
    expect(aggregatePlayerRankings("e", [game()], [{ ...old, actorId: "staff" }], lives, teams).players).toEqual([]);
});
it("shows live goals as provisional and replaces them with one final contribution", () => {
    const live = match();
    live.phase = "open";
    const partial = aggregatePlayerRankings(
        "e",
        [{ ...game(), status: "live", revision: 0 }],
        [],
        [{ competitionFixtureId: "f", status: "live", state: live }],
        teams,
    );
    expect(partial.players[0]).toMatchObject({ goals: 1, provisionalGoals: 1 });
    expect(partial.inProgress).toBe(1);
    const final = aggregatePlayerRankings(
        "e",
        [game()],
        [result()],
        [{ competitionFixtureId: "f", status: "done", state: match() }],
        teams,
    );
    expect(final.players[0]).toMatchObject({ goals: 1, provisionalGoals: 0 });
});
it("aggregates by Discord user through club changes and shares tied positions", () => {
    const second = { ...game("f2"), homeId: "a", awayId: "h" };
    const stats = aggregatePlayerRankings("e", [game(), second], [result(), result("f2")], [], teams);
    expect(stats.players[0]).toMatchObject({ discordId: scorer, goals: 2, clubs: ["Flamengo", "Palmeiras"] });
    const tied = orderedPlayers(
        [
            { ...stats.players[0], discordId: "a" },
            { ...stats.players[0], discordId: "b" },
            { ...stats.players[0], discordId: "c", goals: 1 },
        ],
        "goals",
    );
    expect(tied.map((p) => p.rank)).toEqual([1, 1, 3]);
});
it("marks incomplete history and does not invent missing scorers", () => {
    const s = match();
    s.overview!.events = [s.overview!.events[0]];
    const stats = freezePlayerStatistics(s, "f", { homeGoals: 2, awayGoals: 0 });
    expect(stats.coverage).toBe("partial");
    expect(stats.players[0].goals).toBe(1);
    expect(
        readPlayerStatistics({ ...stats, players: [...stats.players, stats.players[0]] }, { homeGoals: 2, awayGoals: 0 }),
    ).toBeUndefined();
});
it("ignores discarded pre-restart states and records only the replayed match", () => {
    expect(
        aggregatePlayerRankings(
            "e",
            [{ ...game(), status: "scheduled", revision: 2 }],
            [result()],
            [{ competitionFixtureId: null, status: "cancelled", state: match() }],
            teams,
        ).players,
    ).toEqual([]);
    expect(aggregatePlayerRankings("e", [{ ...game(), revision: 3 }], [result(), result("f", 3)], [], teams).players[0].goals).toBe(1);
});
function txHarness(previous?: ReturnType<typeof result>["result"]) {
    const tx = {
        dreemycompetitions_editions: { findUniqueOrThrow: jest.fn(async () => ({ uuid: "e", format: "league", channelId: "c" })) },
        dreemycompetitions_results: {
            create: jest.fn(async (_args: unknown) => ({})),
            findUnique: jest.fn(async () => (previous ? { result: previous } : null)),
        },
        dreemycompetitions_fixtures: { update: jest.fn(async ({ data }: { data: unknown }) => data) },
        dreemycompetitions_participants: { findMany: jest.fn(async () => teams) },
        dreemycompetitions_outbox: { upsert: jest.fn(async () => ({})) },
    };
    return tx;
}
it("freezes individual statistics in the result transaction and preserves them on same-score corrections", async () => {
    const tx = txHarness();
    await settleFixture(
        tx as never,
        { ...game(), revision: 0, lineup: {} } as never,
        { homeGoals: 2, awayGoals: 0 },
        "system",
        "Partida oficial disputada.",
        false,
        match(),
    );
    const stored = tx.dreemycompetitions_results.create.mock.calls[0][0] as unknown as {
        data: { result: ReturnType<typeof result>["result"] };
    };
    expect(stored.data.result.playerStatistics.players[0].goals).toBe(1);
    const corrected = txHarness(stored.data.result);
    await settleFixture(
        corrected as never,
        { ...game(), lineup: {} } as never,
        { homeGoals: 2, awayGoals: 0 },
        "staff",
        "Ajuste de revisão",
        false,
    );
    const saved = corrected.dreemycompetitions_results.create.mock.calls[0][0] as unknown as typeof stored;
    expect(saved.data.result.playerStatistics).toEqual(stored.data.result.playerStatistics);
});

it("checks the edition's server before reading result histories", async () => {
    const read = jest.fn();
    const db = {
        dreemycompetitions_editions: { findUnique: jest.fn(async () => ({ guildId: "another-server" })) },
        dreemycompetitions_results: { findMany: read },
    };
    await expect(competitionPlayerRankings(db as never, "e", "g")).rejects.toThrow("neste servidor");
    expect(read).not.toHaveBeenCalled();
});
