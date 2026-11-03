import { applyDribble, applyPass, applyShot } from "../src/rp/engine";
import { newOverview } from "../src/rp/matchOverview";
import { emptyDice, streetKickoffState, type MatchState, type SheetView } from "../src/rp/types";
import { aggregateCareer, freezePlayerActions } from "../src/competitions/career";
import { careerEmbed, careerPercent } from "../src/rp/careerUi";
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
