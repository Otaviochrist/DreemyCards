import { ACTIONS_PER_HALF, KICKOFF_SECTOR, MINIMA, SECTORS } from "../config/rp";
import { hitsMin, mirrorSector, resolveGk, resolvePass } from "./dice";
import type { ActorRef, MatchState, Side } from "./types";
import { actorKey } from "./types";

function clampSector(sector: number): number {
    return Math.min(SECTORS, Math.max(1, sector));
}

export function eligible(state: MatchState, actor: ActorRef): boolean {
    if (state.phase === "ended") return false;
    if (state.possession !== "human") return false;
    if (state.lastActorKey && state.lastActorKey === actorKey(actor)) return false;
    if (state.ballHolder && actorKey(state.ballHolder) !== actorKey(actor)) {
        if (state.phase === "open" && !state.ballHolder) return true;
        if (state.deadBall === "kickoff" && !state.ballHolder) return true;
        if (state.needsControl) return actorKey(state.ballHolder) === actorKey(actor);
        return actorKey(state.ballHolder) === actorKey(actor);
    }
    return true;
}

export function claimBall(state: MatchState, actor: ActorRef): MatchState {
    if (state.deadBall === "kickoff" && !state.ballHolder) {
        return { ...state, ballHolder: actor, deadBall: null, phase: "open", lastActionAt: Date.now() };
    }
    if (!state.ballHolder && state.possession === "human" && state.phase === "open") {
        return { ...state, ballHolder: actor, lastActionAt: Date.now() };
    }
    return state;
}

export function tickOffensive(state: MatchState, now = Date.now()): MatchState {
    const nextCount = state.offensiveThisHalf + 1;
    if (nextCount < (state.actionsPerHalf ?? ACTIONS_PER_HALF)) {
        return { ...state, offensiveThisHalf: nextCount, lastActionAt: now };
    }
    if (state.half === 1 || state.half === 3) {
        return {
            ...state,
            half: state.half === 1 ? 2 : 4,
            offensiveThisHalf: 0,
            sector: KICKOFF_SECTOR,
            possession: "human",
            ballHolder: null,
            lastActorKey: null,
            needsControl: false,
            aerial: false,
            gkOut: false,
            phase: "open",
            deadBall: "kickoff",
            lastActionAt: now,
            consecutiveLongPass: false,
            avancarStreak: 0,
            lastDribble: null,
        };
    }
    return { ...state, offensiveThisHalf: nextCount, phase: "ended", endedReason: "fulltime", lastActionAt: now };
}

export function turnover(state: MatchState, now = Date.now()): MatchState {
    if (state.competition && state.phase === "ended") return state;
    const nextSide: Side = state.possession === "human" ? "npc" : "human";
    return {
        ...state,
        possession: nextSide,
        sector: mirrorSector(state.sector),
        ballHolder: null,
        needsControl: false,
        aerial: false,
        gkOut: false,
        lastActorKey: state.ballHolder ? actorKey(state.ballHolder) : state.lastActorKey,
        phase: "open",
        deadBall: null,
        lastActionAt: now,
        consecutiveLongPass: false,
        avancarStreak: 0,
        lastDribble: null,
    };
}

export function completePass(
    state: MatchState,
    actor: ActorRef,
    kind: "short" | "long",
    passTotal: number,
    blockTotal: number | null,
    target: ActorRef | null,
    now = Date.now(),
): { state: MatchState; outcome: ReturnType<typeof resolvePass> } {
    if (kind === "long" && state.consecutiveLongPass) {
        return { state, outcome: "out" };
    }
    const min = kind === "short" ? MINIMA.passeCurto : MINIMA.passeLongo;
    const outcome = resolvePass(passTotal, min, blockTotal);
    let next = tickOffensive(state, now);
    if (next.phase === "ended") return { state: next, outcome };
    if (outcome === "intercept" || outcome === "out") {
        const after = turnover({ ...next, sector: state.sector }, now);
        if (outcome === "out") {
            return { state: { ...after, deadBall: "throwin", phase: "dead", possession: after.possession }, outcome };
        }
        return { state: after, outcome };
    }
    const advance = kind === "short" ? 1 : 2;
    const holder = target ?? actor;
    next = {
        ...next,
        sector: clampSector(state.sector + advance),
        ballHolder: holder,
        lastActorKey: actorKey(actor),
        needsControl: true,
        aerial: kind === "long",
        consecutiveLongPass: kind === "long",
        avancarStreak: 0,
        lastDribble: null,
        gkOut: false,
        phase: kind === "long" ? "await_control" : "await_control",
        deadBall: null,
    };
    return { state: next, outcome };
}

export function failRun(state: MatchState, actor: ActorRef, now = Date.now()): MatchState {
    const next = tickOffensive(state, now);
    if (next.phase === "ended") return next;
    return turnover({ ...next, ballHolder: actor, lastActorKey: actorKey(actor) }, now);
}

/** Correr acertou: avança 1 e espera x1 de drible. */
export function succeedRun(state: MatchState, actor: ActorRef, now = Date.now()): MatchState {
    const next = tickOffensive(state, now);
    if (next.phase === "ended") return next;
    return {
        ...next,
        sector: clampSector(state.sector + 1),
        ballHolder: actor,
        lastActorKey: actorKey(actor),
        phase: "await_dribble",
        needsControl: false,
        aerial: false,
        consecutiveLongPass: false,
    };
}

/** Perder o drible depois do correr: posse vira, setor já avançado é espelhado. */
export function loseDribbleAfterRun(state: MatchState, now = Date.now()): MatchState {
    return turnover(state, now);
}

export function winDribble(state: MatchState, actor: ActorRef, kind: string, now = Date.now()): MatchState {
    if (state.competition && state.phase === "ended") return state;
    const next = state.phase === "await_dribble" ? state : tickOffensive(state, now);
    if (next.phase === "ended") return next;
    return {
        ...next,
        ballHolder: actor,
        lastActorKey: actorKey(actor),
        phase: "open",
        needsControl: false,
        lastDribble: kind,
        avancarStreak: kind === "avancar" ? state.avancarStreak + 1 : 0,
        consecutiveLongPass: false,
        lastActionAt: now,
    };
}

export function applyDominar(state: MatchState, actor: ActorRef, total: number, now = Date.now()): MatchState {
    if (!hitsMin(total, MINIMA.dominio)) return turnover(state, now);
    return {
        ...state,
        needsControl: false,
        aerial: false,
        phase: "open",
        ballHolder: actor,
        lastActionAt: now,
    };
}

export function applyHeaderControl(state: MatchState, actor: ActorRef, total: number, now = Date.now()): MatchState {
    if (!hitsMin(total, MINIMA.cabeceioDominio)) return turnover(state, now);
    return {
        ...state,
        needsControl: false,
        aerial: false,
        phase: "open",
        ballHolder: actor,
        lastActionAt: now,
    };
}

export function isolatedShot(state: MatchState, defenderBlocks: boolean, now = Date.now()): MatchState {
    const next = tickOffensive(state, now);
    if (next.phase === "ended") return next;
    if (!defenderBlocks) {
        return { ...turnover(next, now), deadBall: "goalkick", phase: "dead" };
    }
    return turnover(next, now);
}

export function finishShot(state: MatchState, shotTotal: number, gkTotal: number, now = Date.now()): MatchState {
    const next = tickOffensive(state, now);
    if (next.phase === "ended" && !state.competition) return next;
    const result = resolveGk(shotTotal, gkTotal);
    if (result === "goal") {
        const humanScores = state.possession === "human";
        const scored: MatchState = {
            ...next,
            humanGoals: state.humanGoals + (humanScores ? 1 : 0),
            npcGoals: state.npcGoals + (humanScores ? 0 : 1),
            sector: KICKOFF_SECTOR,
            possession: humanScores ? "npc" : "human",
            ballHolder: null,
            lastActorKey: null,
            needsControl: false,
            aerial: false,
            gkOut: false,
            phase: next.phase === "ended" ? "ended" : "open",
            deadBall: "kickoff",
            consecutiveLongPass: false,
        };
        return scored;
    }
    if (next.phase === "ended") return next;
    if (result === "corner") {
        return { ...next, deadBall: "corner", phase: "dead", gkOut: false };
    }
    return turnover({ ...next, gkOut: false }, now);
}

export function legalShot(state: MatchState, placed: boolean): boolean {
    if (placed) return state.sector === 5;
    return state.sector === 6 || state.sector === 7;
}

export function legalHeader(state: MatchState): boolean {
    return state.aerial === true && state.needsControl === true;
}

export function woIfStale(state: MatchState, now: number, woMs: number): MatchState {
    if (state.competition) return state;
    if (state.phase === "ended") return state;
    if (now - state.lastActionAt < woMs) return state;
    return { ...state, phase: "ended", endedReason: "wo" };
}
