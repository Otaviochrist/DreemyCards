/** Local design fixtures only: never loads a database or publishes to Discord. */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { streetKickoffState, type MatchState } from "../src/rp/types";
import { newOverview } from "../src/rp/matchOverview";
import { matchSummaryPage, matchDetailPage } from "../src/ui/matchMomentum";

function fixture(): MatchState {
    const state = streetKickoffState("design-fixture", "demo-casa", "demo-fora", [], [], 2);
    state.phase = "ended";
    state.endedReason = "fulltime";
    state.humanGoals = 2;
    state.npcGoals = 1;
    state.overviewContext = { guildId: "preview", channelId: "preview", homeName: "Palmeiras", awayName: "Flamengo" };
    state.overview = newOverview();
    state.overview.labels = { atacante: "Atacante 9", meia: "Meia 10", ponta: "Ponta 7" };
    Object.assign(state.overview.teams.home, {
        actions: 45,
        passes: 24,
        completedPasses: 19,
        shots: 8,
        onTarget: 5,
        saves: 2,
        dribbles: 7,
        wonDribbles: 4,
        recoveries: 5,
        fouls: 3,
        yellows: 1,
        corners: 3,
    });
    Object.assign(state.overview.teams.away, {
        actions: 39,
        passes: 21,
        completedPasses: 16,
        shots: 6,
        onTarget: 3,
        saves: 3,
        dribbles: 6,
        wonDribbles: 3,
        recoveries: 4,
        fouls: 5,
        yellows: 2,
        corners: 2,
    });
    state.overview.events = [
        { seq: 12, half: 1, turn: 12, side: "home", kind: "goal", actorId: "atacante", assistId: "meia" },
        { seq: 31, half: 2, turn: 10, side: "away", kind: "goal", actorId: "ponta" },
        { seq: 39, half: 2, turn: 18, side: "home", kind: "goal", actorId: "atacante" },
    ];
    // Explicitly illustrative, deterministic pressure; production uses the recorded actions only.
    state.overview.momentum = Array.from({ length: 42 }, (_, i) => ({
        seq: i + 1,
        half: i < 21 ? 1 : 2,
        turn: (i % 21) + 1,
        value: Math.round(Math.sin(i * 0.49) * 38 + Math.cos(i * 0.19) * 17),
    }));
    return state;
}
async function main() {
    const output = path.resolve(process.argv[2] ?? "docs/previews/overview-premium");
    await mkdir(output, { recursive: true });
    const normal = fixture(),
        empty = fixture(),
        missing = fixture(),
        long = fixture(),
        many = fixture(),
        extra = fixture();
    empty.humanGoals = 0;
    empty.npcGoals = 0;
    empty.overview = newOverview();
    delete missing.overview;
    missing.phase = "open";
    long.overviewContext!.homeName = "Associação Desportiva dos Campeões da Região Metropolitana";
    long.overviewContext!.awayName = "Clube Atlético Internacional dos Trabalhadores do Litoral";
    long.overview!.labels!.atacante = "Alexandre Henrique de Albuquerque e Vasconcelos";
    long.overview!.labels!.meia = "João Guilherme da Silva e Souza";
    long.humanGoals = 123;
    long.npcGoals = 111;
    long.overview!.partial = true;
    many.overview!.events = Array.from({ length: 19 }, (_, i) => ({
        seq: i + 1,
        half: i < 10 ? 1 : 2,
        turn: (i % 10) + 1,
        side: i % 2 ? "home" : "away",
        kind: i % 4 === 0 ? "yellow" : "goal",
        actorId: "atacante",
        assistId: i % 2 ? "meia" : undefined,
    }));
    many.humanGoals = 9;
    many.npcGoals = 5;
    Object.assign(many.overview!.teams.home, { actions: 500, shots: 15, onTarget: 12, saves: 3 });
    Object.assign(many.overview!.teams.away, { actions: 500, shots: 11, onTarget: 8 });
    many.overview!.momentum = Array.from({ length: 1000 }, (_, i) => ({
        seq: i + 1,
        half: i < 500 ? 1 : 2,
        turn: (i % 500) + 1,
        value: Math.round(Math.sin(i * 0.17) * 90),
    }));
    extra.half = 4;
    extra.competition = {
        fixtureId: "preview",
        guildId: "preview",
        homeName: "Palmeiras",
        awayName: "Flamengo",
        sheets: {},
        npcConst: { home: 2, away: 2 },
        decisive: true,
        extraTime: true,
        baseline: { home: 0, away: 0 },
        shootout: {
            orders: { home: [], away: [] },
            ready: { home: true, away: true },
            since: 0,
            pending: null,
            winner: "home",
            kicks: [
                { side: "home", kicker: "atacante", scored: true, shot: 9, save: 5 },
                { side: "away", kicker: "ponta", scored: false, shot: 5, save: 7 },
            ],
        },
    };
    extra.overview!.momentum = Array.from({ length: 56 }, (_, i) => ({
        seq: i + 1,
        half: i < 21 ? 1 : i < 42 ? 2 : i < 49 ? 3 : 4,
        turn: i < 42 ? (i % 21) + 1 : ((i - 42) % 7) + 1,
        value: Math.round(Math.sin(i * 0.29) * 52),
    }));
    const longMany = structuredClone(long);
    longMany.overview!.labels!.meia = "João Guilherme de Albuquerque e Vasconcelos da Silva e Souza da Região Metropolitana";
    longMany.overview!.labels!.ponta = "Rodrigo Fernando de Albuquerque da Silva e Souza";
    longMany.overview!.events = Array.from({ length: 8 }, (_, i) => ({
        seq: i + 1,
        half: 1,
        turn: i + 1,
        side: i % 2 ? "away" : "home",
        kind: "goal",
        actorId: i % 2 ? "ponta" : "atacante",
        assistId: "meia",
    }));
    const results = [];
    for (const [name, state] of Object.entries({ normal, empty, missing, long, many, extra, longMany })) {
        for (const view of ["summary", "stats", "events"] as const) {
            const start = performance.now();
            const buffer = view === "summary" ? await matchSummaryPage(state, 0, true) : await matchDetailPage(state, view, 0, true);
            const filename = `${name}-${view}.png`;
            await writeFile(path.join(output, filename), buffer);
            results.push({
                file: filename,
                ms: Math.round(performance.now() - start),
                bytes: buffer.length,
                width: buffer.readUInt32BE(16),
                height: buffer.readUInt32BE(20),
            });
        }
    }
    await writeFile(path.join(output, "many-events-page-3.png"), await matchDetailPage(many, "events", 2, true));
    const start = performance.now();
    await matchSummaryPage(extra, 0, true);
    const report = {
        illustrative: true,
        results,
        warmMs: +(performance.now() - start).toFixed(2),
        rssMB: +(process.memoryUsage().rss / 1048576).toFixed(1),
    };
    await writeFile(path.join(output, "render-report.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(JSON.stringify(report, null, 2));
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
