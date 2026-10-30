import {
    formatAccuracy,
    formatCount,
    normalizeMomentum,
    overviewActionDistribution,
    overviewEventDetails,
    overviewMatchContext,
    overviewScore,
    overviewStatistics,
} from "../src/ui/overviewPresentation";
import { streetKickoffState, type MatchEvent, type StreetMatchState } from "../src/rp/types";

function match(): StreetMatchState {
    const state = streetKickoffState("match", "captain-home", "captain-away", ["player-home"], ["player-away"], 3);
    state.overviewContext = { guildId: "guild", channelId: "channel", homeName: "Clube da Casa", awayName: "Clube Visitante" };
    return state;
}
function competition(): StreetMatchState {
    const state = match();
    state.competition = {
        fixtureId: "fixture",
        guildId: "guild",
        homeName: "Flamengo",
        awayName: "Palmeiras",
        npcConst: { home: 3, away: 3 },
        sheets: {},
        decisive: true,
        extraTime: true,
        baseline: { home: 0, away: 0 },
    };
    return state;
}
function event(patch: Partial<MatchEvent> = {}): MatchEvent {
    return { kind: "goal", seq: 1, half: 1, turn: 4, side: "home", actorId: "123456789123456789", ...patch };
}

describe("overview presentation values", () => {
    it.each([undefined, null, "3", -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("keeps invalid count %p unavailable", (value) => {
        expect(formatCount(value)).toBe("—");
    });
    it("preserves zero as real data and formats valid integer counts", () => {
        expect(formatCount(0)).toBe("0");
        expect(formatCount(17)).toBe("17");
    });
    it("distinguishes no attempts from a measured zero-percent success rate", () => {
        expect(formatAccuracy(0, 0)).toEqual({ primary: "0/0", secondary: "Sem tentativas", value: null });
        expect(formatAccuracy(0, 4)).toEqual({ primary: "0/4", secondary: "0%", value: 0 });
        expect(formatAccuracy(2, 3)).toEqual({ primary: "2/3", secondary: "67%", value: 2 });
    });
    it.each([
        [1, 0],
        [5, 4],
        [-1, 2],
        [2, -1],
        [1.2, 4],
        [2, NaN],
        [Infinity, 4],
        ["2", 3],
        [undefined, undefined],
    ])("does not invent accuracy for invalid counters %p/%p", (good, total) => {
        expect(formatAccuracy(good, total)).toEqual({ primary: "—", value: null });
    });
    it("returns the existing ten statistics in an explicit stable order", () => {
        const state = match();
        Object.assign(state.overview!.teams.home, { shots: 9, passes: 12, completedPasses: 8, dribbles: 3, wonDribbles: 1 });
        const rows = overviewStatistics(state);
        expect(rows.map((row) => row.key)).toEqual([
            "shots",
            "onTarget",
            "saves",
            "passes",
            "dribbles",
            "recoveries",
            "fouls",
            "corners",
            "yellows",
            "reds",
        ]);
        expect(rows[0].home).toEqual({ primary: "9", value: 9 });
        expect(rows[3].home).toEqual({ primary: "8/12", secondary: "67%", value: 8 });
        expect(rows[4].home).toEqual({ primary: "1/3", secondary: "33%", value: 1 });
        expect(rows[3].away.secondary).toBe("Sem tentativas");
    });
    it("keeps missing statistics unavailable instead of creating zero counts", () => {
        const state = match();
        delete state.overview;
        const rows = overviewStatistics(state);
        expect(rows).toHaveLength(10);
        expect(rows.every((row) => row.home.primary === "—" && row.away.primary === "—" && row.home.value === null)).toBe(true);
        expect(overviewActionDistribution(state)).toBeNull();
    });
    it("derives action distribution only from valid recorded actions", () => {
        const state = match();
        expect(overviewActionDistribution(state)).toBeNull();
        state.overview!.teams.home.actions = 2;
        state.overview!.teams.away.actions = 1;
        expect(overviewActionDistribution(state)).toEqual({ home: 67, away: 33 });
        state.overview!.teams.home.actions = 0;
        expect(overviewActionDistribution(state)).toEqual({ home: 0, away: 100 });
        state.overview!.teams.away.actions = NaN;
        expect(overviewActionDistribution(state)).toBeNull();
    });
});

describe("overview event details", () => {
    it("uses saved player and assist names, and actual team identities", () => {
        const state = competition();
        state.overview!.labels = { "123456789123456789": "Nome do jogador", assistant: "Companheiro" };
        expect(overviewEventDetails(state, event({ assistId: "assistant" }))).toEqual({
            title: "Gol",
            actor: "Nome do jogador",
            detail: "Assistência: Companheiro",
            when: "1º tempo · turno 4",
            team: "Flamengo",
            side: "home",
        });
    });
    it("does not fabricate player names, shirt numbers or assists", () => {
        const state = match();
        expect(overviewEventDetails(state, event()).actor).toBe("Jogador 456789");
        expect(overviewEventDetails(state, event()).detail).toBe("Sem assistência");
        const npc = overviewEventDetails(state, event({ actorId: "npc:away:0", side: "away", half: 3, turn: 2 }));
        expect(npc.actor).toBe("Bot 1 (Fora)");
        expect(npc.team).toBe("Clube Visitante");
        expect(npc.when).toBe("1º da prorrogação · turno 2");
    });
    it("labels existing injuries as post-game and preserves their game-based duration", () => {
        const state = match();
        expect(overviewEventDetails(state, event({ kind: "injury", injuryGames: 1 })).detail).toBe("Afastamento: 1 jogo");
        const injury = overviewEventDetails(state, event({ kind: "injury", injuryGames: 5 }));
        expect(injury.when).toBe("Pós-jogo");
        expect(injury.detail).toBe("Afastamento: 5 jogos");
        expect(overviewEventDetails(state, event({ kind: "injury" })).detail).toBe("Afastamento não informado");
    });
    it("distinguishes second-yellow dismissals and shootout events without inventing minutes", () => {
        const state = match();
        expect(overviewEventDetails(state, event({ kind: "yellow", secondYellow: true })).title).toBe("Segundo amarelo");
        expect(overviewEventDetails(state, event({ kind: "red", secondYellow: true })).title).toBe("Expulsão por segundo amarelo");
        const penalty = overviewEventDetails(state, event({ kind: "penaltyMiss", turn: 6 }));
        expect(penalty.title).toBe("Pênalti não convertido");
        expect(penalty.when).toBe("Disputa de pênaltis · cobrança 6");
        expect(penalty.detail).toBeUndefined();
    });
});

describe("overview match context and scores", () => {
    it("distinguishes club official matches, club friendlies, street games and competitions", () => {
        const state = match();
        expect(overviewMatchContext(state)).toEqual({ type: "Amistoso", status: "Em andamento" });
        state.clubFixture = { fixtureId: "fixture", clubId: "club", resting: [], reward: true };
        expect(overviewMatchContext(state).type).toBe("Partida oficial");
        state.clubFixture.reward = false;
        expect(overviewMatchContext(state).type).toBe("Amistoso de clube");
        expect(overviewMatchContext(competition()).type).toBe("Competição");
    });
    it("reports the actual current status rather than always claiming full-time", () => {
        const state = match();
        state.half = 3;
        expect(overviewMatchContext(state).status).toBe("Prorrogação");
        state.phase = "penalties";
        expect(overviewMatchContext(state).status).toBe("Disputa de pênaltis");
        state.phase = "ended";
        expect(overviewMatchContext(state).status).toBe("Encerrada");
        state.endedReason = "wo";
        expect(overviewMatchContext(state).status).toBe("Encerrada por W.O.");
        state.endedReason = "cancelled";
        expect(overviewMatchContext(state).status).toBe("Cancelada");
    });
    it("keeps regulation and penalty scores separate", () => {
        const state = competition();
        state.humanGoals = 2;
        state.npcGoals = 2;
        expect(overviewScore(state)).toEqual({ home: "2", away: "2", penalties: null });
        state.competition!.shootout = {
            orders: { home: [], away: [] },
            ready: { home: true, away: true },
            since: 1,
            pending: null,
            winner: "home",
            kicks: [
                { side: "home", kicker: "a", shot: 13, save: 5, scored: true },
                { side: "away", kicker: "b", shot: 3, save: 6, scored: false },
            ],
        };
        expect(overviewScore(state)).toEqual({ home: "2", away: "2", penalties: "1 × 0" });
        state.humanGoals = NaN;
        expect(overviewScore(state).home).toBe("—");
    });
});

describe("momentum normalization", () => {
    it("filters malformed points, clamps pressure and preserves sequence order and the source state", () => {
        const state = match();
        state.overview!.momentum = [
            { seq: 1, half: 1, turn: 1, value: 140 },
            { seq: 0, half: 1, turn: 1, value: 9 },
            { seq: 2, half: 5, turn: 2, value: 8 },
            { seq: 4, half: 2, turn: 4, value: NaN },
            { seq: 3, half: 2, turn: 2, value: -130 },
        ];
        const original = structuredClone(state);
        expect(normalizeMomentum(state)).toEqual([
            { seq: 1, half: 1, turn: 1, value: 100 },
            { seq: 3, half: 2, turn: 2, value: -100 },
        ]);
        expect(state).toEqual(original);
    });
    it("does not modify the state when preparing a complete presentation", () => {
        const state = match();
        const original = structuredClone(state);
        overviewStatistics(state);
        overviewActionDistribution(state);
        overviewMatchContext(state);
        overviewEventDetails(state, event());
        overviewScore(state);
        normalizeMomentum(state);
        expect(state).toEqual(original);
    });
});
