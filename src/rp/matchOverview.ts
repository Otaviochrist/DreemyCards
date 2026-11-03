import type { MatchState, MatchOverview, PlayerActionStatistics, SheetView, StreetAction, StreetSide, TeamStatistics } from "./types";

const opposite = (side: StreetSide): StreetSide => (side === "home" ? "away" : "home");
const emptyStats = (): TeamStatistics => ({
    actions: 0,
    passes: 0,
    completedPasses: 0,
    shots: 0,
    onTarget: 0,
    saves: 0,
    dribbles: 0,
    wonDribbles: 0,
    recoveries: 0,
    fouls: 0,
    yellows: 0,
    reds: 0,
    corners: 0,
});
export const emptyPlayerActions = (): PlayerActionStatistics => ({
    passes: 0,
    completedPasses: 0,
    shots: 0,
    dribbles: 0,
    wonDribbles: 0,
    tackles: 0,
    wonTackles: 0,
    shotsFaced: 0,
    saves: 0,
});
function playerLine(o: MatchOverview, sheet: SheetView | null): PlayerActionStatistics | null {
    if (!sheet?.discordId || sheet.discordId.startsWith("npc:")) return null;
    o.players ??= {};
    return (o.players[sheet.discordId] ??= emptyPlayerActions());
}
export function newOverview(partial = false): MatchOverview {
    return {
        version: 1,
        partial,
        teams: { home: emptyStats(), away: emptyStats() },
        events: [],
        momentum: [],
        pressure: { home: 0, away: 0 },
        publication: "pending",
    };
}
export type Resolution = { completedPass?: boolean; onTarget?: boolean; recovered?: boolean; advantage?: boolean };
/** Pure: callers only persist this state after the action/duel has actually resolved. */
export function recordAction(
    before: MatchState,
    after: MatchState,
    actor: SheetView,
    action: StreetAction,
    opponent: SheetView | null,
    resolution: Resolution = {},
): MatchState {
    const o: MatchOverview = structuredClone(
        before.overview ?? newOverview(before.offensiveThisHalf > 0 || before.half > 1 || before.humanGoals + before.npcGoals > 0),
    );
    const side = before.overviewSide ?? "home",
        other = opposite(side),
        stats = o.teams[side];
    const seq = o.momentum.length + 1,
        half = before.half,
        turn = Math.max(1, before.offensiveThisHalf, after.offensiveThisHalf);
    const changedFoul = after.lastFoul && after.lastFoul !== before.lastFoul;
    const goal = after.humanGoals > before.humanGoals;
    const retained = after.possession === "human";
    const mine = playerLine(o, actor),
        theirs = playerLine(o, opponent);
    stats.actions++;
    const pass =
        action.kind === "pass" ||
        (action.kind === "header" && action.header === "passe") ||
        (action.kind === "setPiece" && ["throwin", "corner", "gkLaunch"].includes(action.piece));
    const shot =
        action.kind === "shot" ||
        action.kind === "headerSave" ||
        (action.kind === "header" && action.header === "chute" && !resolution.recovered) ||
        (action.kind === "setPiece" && ["fk", "pen"].includes(action.piece));
    const counted = !changedFoul || resolution.advantage;
    if (counted && pass) {
        stats.passes++;
        if (mine) mine.passes++;
        if (resolution.completedPass) {
            stats.completedPasses++;
            if (mine) mine.completedPasses++;
            const receiver = after.ballHolder?.kind === "sheet" ? after.ballHolder.controllerId : null;
            o.assist = receiver && receiver !== actor.discordId ? { side, fromId: actor.discordId, toId: receiver } : undefined;
        }
    }
    if (counted && shot) {
        stats.shots++;
        if (mine) mine.shots++;
        if (resolution.onTarget) {
            stats.onTarget++;
            if (!goal) o.teams[other].saves++;
            if (theirs) {
                theirs.shotsFaced++;
                if (!goal) theirs.saves++;
            }
        }
    }
    if (counted && action.kind === "dribble") {
        stats.dribbles++;
        if (mine) mine.dribbles++;
        if (retained) {
            stats.wonDribbles++;
            if (mine) mine.wonDribbles++;
        }
    }
    // Any outfield duel the defender contested; a won tackle is one that took the ball.
    if (theirs && !shot && action.kind !== "control") {
        theirs.tackles++;
        if (resolution.recovered) theirs.wonTackles++;
    }
    if (resolution.recovered && opponent) o.teams[other].recoveries++;
    if (action.kind === "setPiece" && action.piece === "corner") stats.corners++;
    if (changedFoul) {
        const foul = after.lastFoul!;
        const offenderSide = foul.offenderId === actor.discordId ? side : other;
        const defending = o.teams[offenderSide];
        defending.fouls++;
        o.events.push({ seq, half, turn, side: offenderSide, actorId: foul.offenderId, kind: "foul" });
        if (foul.card === "yellow" || foul.secondYellow) {
            defending.yellows++;
            o.events.push({
                seq,
                half,
                turn,
                side: offenderSide,
                actorId: foul.offenderId,
                kind: "yellow",
                secondYellow: foul.secondYellow,
            });
        }
        if (foul.card === "red") {
            defending.reds++;
            o.events.push({ seq, half, turn, side: offenderSide, actorId: foul.offenderId, kind: "red", secondYellow: foul.secondYellow });
        }
    }
    if (goal)
        o.events.push({
            seq,
            half,
            turn,
            side,
            actorId: actor.discordId,
            kind: "goal",
            goalScore:
                side === "home" ? { home: after.humanGoals, away: after.npcGoals } : { home: after.npcGoals, away: after.humanGoals },
            goalNotification: { status: "pending", createdAt: Date.now(), nextAt: Date.now() + 2000, attempts: 0 },
            assistId: o.assist?.side === side && o.assist.toId === actor.discordId ? o.assist.fromId : undefined,
        });
    if (goal) o.goalNotificationsPending = true;
    // A new pass replaces the candidate. Control, running and dribbling keep it alive.
    if (!retained || goal || (shot && after.deadBall) || (changedFoul && !resolution.advantage)) delete o.assist;
    const advancement = retained ? Math.max(0, after.sector - before.sector) : 0;
    // Defensive rolls do not add an attacking action. Danger depends on progress and quality.
    const dangerousSector = Math.max(0, before.sector - 4);
    const completed = Boolean(resolution.completedPass);
    const weight =
        changedFoul && !resolution.advantage
            ? 0
            : shot
              ? 12 + (resolution.onTarget ? 18 : 0) + (goal ? 12 : 0) + dangerousSector * 3
              : retained && action.kind === "dribble"
                ? 12 + dangerousSector * 3
                : retained && action.kind === "run"
                  ? 6 + advancement * 4 + dangerousSector * 2
                  : completed
                    ? 1 + advancement * 3 + dangerousSector * 2
                    : 0;
    const reset = o.momentum.length && o.momentum[o.momentum.length - 1].half !== half;
    if (reset) o.pressure = { home: 0, away: 0 };
    o.pressure[side] = Math.min(100, o.pressure[side] * 0.55 + weight);
    o.pressure[other] *= 0.3;
    if (!retained && !goal && !shot) o.pressure[side] *= 0.15;
    o.momentum.push({ seq, half, turn, value: Math.round(o.pressure.home - o.pressure.away) });
    if (goal || after.deadBall === "goalkick") o.pressure = { home: 0, away: 0 };
    return { ...after, overview: o };
}
export function possession(o: MatchOverview): { home: number; away: number } | null {
    const sum = o.teams.home.actions + o.teams.away.actions;
    if (!sum) return null;
    const home = Math.round((o.teams.home.actions * 100) / sum);
    return { home, away: 100 - home };
}
export function recordInjury(state: MatchState, actorId: string, games: number, side: StreetSide): void {
    if (!state.overview || games <= 0) return;
    state.overview.events.push({
        kind: "injury",
        actorId,
        injuryGames: games,
        side,
        seq: state.overview.momentum.length,
        half: state.half,
        turn: state.offensiveThisHalf,
    });
}
export function recordLegacyDefense(before: MatchState, after: MatchState, actorId: string): MatchState {
    const o = structuredClone(before.overview ?? newOverview(true));
    o.partial = true; // The legacy NPC flow does not expose a complete opposing action stream.
    const stats = o.teams.home;
    if (before.possession === "npc" && after.possession === "human") stats.recoveries++;
    if (after.lastFoul && after.lastFoul !== before.lastFoul) {
        const foul = after.lastFoul,
            event = {
                seq: o.momentum.length,
                half: before.half,
                turn: Math.max(1, after.offensiveThisHalf),
                side: "home" as const,
                actorId,
            };
        stats.fouls++;
        o.events.push({ ...event, kind: "foul" });
        if (foul.card === "yellow" || foul.secondYellow) {
            stats.yellows++;
            o.events.push({ ...event, kind: "yellow", secondYellow: foul.secondYellow });
        }
        if (foul.card === "red") {
            stats.reds++;
            o.events.push({ ...event, kind: "red", secondYellow: foul.secondYellow });
        }
    }
    return { ...after, overview: o };
}
export function recordShootout(state: MatchState, actorId: string, side: StreetSide, scored: boolean, kick: number): void {
    if (!state.overview) return;
    state.overview.events.push({
        seq: state.overview.momentum.length,
        half: state.half,
        turn: kick,
        side,
        actorId,
        kind: scored ? "penaltyGoal" : "penaltyMiss",
    });
}
