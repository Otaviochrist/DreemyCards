import { applyPass, applyControl, applyShot, applyDribble, applyHeader, applyHeaderSave, applySetPiece } from "../src/rp/engine";
import { fromSideView, toSideView, withPending, resolveStreetPending } from "../src/rp/streetEngine";
import { newOverview, possession, recordInjury, recordShootout } from "../src/rp/matchOverview";
import { emptyDice, streetKickoffState, type MatchState, type SheetView } from "../src/rp/types";
import { overviewEvent } from "../src/rp/overviewUi";

const a: SheetView = { id: "a", discordId: "a", position: "mc", dice: emptyDice(20), fintas: 5, skillId: null, trained: [] };
const b: SheetView = { ...a, id: "b", discordId: "b", position: "ca" };
const defender: SheetView = { ...a, id: "d", discordId: "d", position: "zag" };
const keeper: SheetView = { ...a, id: "gk", discordId: "gk", position: "gk" };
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

it("tracks a pass, control and goal with the correct assist and possession actions", () => {
    const initial = base();
    const passed = stateOf(applyPass(initial, a, "short", actor(b), draws(0.99, 0.4), defender));
    expect(initial.overview!.teams.home.actions).toBe(0);
    const controlled = stateOf(applyControl(JSON.parse(JSON.stringify(passed)), b, () => 0.99));
    const scored = stateOf(applyShot(controlled, b, true, false, draws(0.99, 0.3), keeper));
    expect(scored.humanGoals).toBe(1);
    expect(scored.overview!.events).toContainEqual(expect.objectContaining({ kind: "goal", actorId: "b", assistId: "a", side: "home" }));
    expect(scored.overview!.teams.home).toMatchObject({ actions: 3, passes: 1, completedPasses: 1, shots: 1, onTarget: 1 });
    expect(scored.overview!.teams.away.actions).toBe(0);
    expect(possession(scored.overview!)).toEqual({ home: 100, away: 0 });
});
it("keeps an assist through a dribble but clears it on loss of possession", () => {
    let state: MatchState = { ...base(), sector: 5, phase: "await_dribble", overview: newOverview(), ballHolder: actor(b) };
    state.overview!.assist = { side: "home", fromId: "a", toId: "b" };
    state = stateOf(applyDribble(state, b, "avancar", draws(0.99, 0.4), defender));
    expect(state.overview!.assist).toEqual({ side: "home", fromId: "a", toId: "b" });
    const lost = stateOf(applyShot({ ...state, sector: 6, lastActorKey: null }, b, false, false, () => 0, keeper));
    expect(lost.overview!.assist).toBeUndefined();
    expect(lost.overview!.teams.home).toMatchObject({ shots: 1, onTarget: 0 });
    expect(lost.overview!.teams.away.saves).toBe(0);
});
it("records the away side in canonical coordinates and retains colors/scores orientation", () => {
    const initial = { ...base(), possession: "npc" as const, sector: 6, ballHolder: actor(b) };
    const view = toSideView(initial, "away");
    const scored = stateOf(applyShot(view, b, false, false, draws(0.99, 0.3), keeper));
    const canonical = fromSideView(scored, "away", initial);
    expect(canonical.npcGoals).toBe(1);
    expect(canonical.overview!.events[0]).toMatchObject({ kind: "goal", side: "away" });
    expect(canonical.overview!.teams.away.shots).toBe(1);
    expect(canonical.overview!.teams.home.actions).toBe(0);
    expect(canonical.overview!.momentum[0].value).toBeLessThan(0);
});
it("records a header only after the goalkeeper response, without counting the defense as possession", () => {
    const initial = { ...base(), ballHolder: actor(b), sector: 6, aerial: true, needsControl: true };
    const aerial = applyHeader(initial, b, "chute", draws(0.99, 0.4), defender, null, true);
    expect(aerial.ok && aerial.headerShot).toBeDefined();
    expect(aerial.state.overview!.teams.home.shots).toBe(0);
    const pending = withPending(initial, { side: "away", sheet: keeper }, b.discordId, {
        kind: "headerSave",
        shotTotal: aerial.ok ? aerial.headerShot! : 0,
    });
    const result = resolveStreetPending(pending, b, keeper, "desarme", () => 0.3);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.overview!.teams.home).toMatchObject({ actions: 1, shots: 1, onTarget: 1 });
    expect(result.state.overview!.teams.away.actions).toBe(0);
});
it("counts saved shots and corners without inventing saves for off-target shots", () => {
    const s = { ...base(), sector: 6, ballHolder: actor(b) };
    const result = stateOf(applyShot(s, b, false, false, draws(0.8, 0.8), keeper));
    expect(result.deadBall).toBe("corner");
    expect(result.overview!.teams.away.saves).toBe(1);
    expect(result.overview!.teams.home).toMatchObject({ shots: 1, onTarget: 1 });
});
it("records two yellows and an expulsion in order, without counting defensive actions as possession", () => {
    const first = stateOf(applyPass(base(), a, "short", actor(b), draws(0.99, 0, 0.99), defender));
    const playable = { ...first, deadBall: null, phase: "open" as const, ballHolder: actor(a) };
    const second = stateOf(applyPass(playable, a, "short", actor(b), draws(0.99, 0, 0.99), defender));
    expect(second.overview!.events.map((e) => e.kind)).toEqual(["foul", "yellow", "foul", "yellow", "red"]);
    expect(second.overview!.teams.away).toMatchObject({ actions: 0, fouls: 2, yellows: 2, reds: 1 });
    expect(second.overview!.events.at(-1)?.secondYellow).toBe(true);
});
it("does not mutate the live record during a preview or rejected action", () => {
    const s = base(),
        before = JSON.stringify(s);
    applyPass(s, a, "short", actor(b), () => 0.5, defender);
    expect(JSON.stringify(s)).toBe(before);
    const rejected = applyShot(s, a, false, false, () => {
        throw new Error("must not roll");
    });
    expect(rejected.ok).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
});
it("clears assists at halftime and releases a friendly overview only after the final goal", () => {
    const s = { ...base(), offensiveThisHalf: 20 };
    const next = stateOf(applyPass(s, a, "short", actor(b), draws(0.99, 0.4), defender));
    expect(next.half).toBe(2);
    expect(next.overview!.assist).toBeUndefined();
    expect(next.overview!.ready).not.toBe(true);
    const final = stateOf(
        applyShot(
            { ...base(), half: 2, sector: 6, offensiveThisHalf: 20, ballHolder: actor(b) },
            b,
            false,
            false,
            draws(0.99, 0.3),
            keeper,
        ),
    );
    expect(final.phase).toBe("ended");
    expect(final.overview!.ready).toBe(true);
    expect(final.overview!.events[0]).toMatchObject({ half: 2, turn: 21, kind: "goal" });
});
it("shows post-match injuries and shootout goals separately from regulation statistics", () => {
    const s = base();
    recordInjury(s, "a", 2, "home");
    recordShootout(s, "b", "home", true, 1);
    expect(overviewEvent(s.overview!.events[0])).toContain("Pós-jogo");
    expect(overviewEvent(s.overview!.events[1])).toContain("Disputa de pênaltis");
    expect(s.overview!.teams.home.shots).toBe(0);
    expect(possession(s.overview!)).toBeNull();
});
it("finishes an immediate header save with exactly one offensive event", () => {
    const s = { ...base(), sector: 6, ballHolder: actor(b), aerial: true, needsControl: true };
    const end = stateOf(applyHeaderSave(s, b, 15, () => 0.1, keeper));
    expect(end.overview!.teams.home.actions).toBe(1);
    expect(end.overview!.events.filter((e) => e.kind === "goal")).toHaveLength(1);
});
it.each(["throwin", "corner", "gkLaunch"] as const)("credits an assist from %s after control and a goal", (piece) => {
    const passer = piece === "gkLaunch" ? { ...a, position: "gk" as const } : a;
    const s = { ...base(), sector: 6, deadBall: piece === "gkLaunch" ? ("goalkick" as const) : piece, phase: "dead" as const };
    const passed = stateOf(applySetPiece(s, passer, piece, () => 0.99, null, actor(b)));
    const controlled = stateOf(applyControl(passed, b, () => 0.99));
    const scored = stateOf(applyShot(controlled, b, false, false, draws(0.99, 0.3), keeper));
    expect(scored.overview!.events.find((e) => e.kind === "goal")).toMatchObject({ assistId: "a", actorId: "b" });
});
it("uses the last completed pass rather than the first pass of the attack", () => {
    const c = { ...b, id: "c", discordId: "c" };
    const first = stateOf(applyPass(base(), a, "short", actor(b), draws(0.99, 0.4), defender));
    const controlled = stateOf(applyControl(first, b, () => 0.99));
    const second = stateOf(applyPass(controlled, b, "short", actor(c), draws(0.99, 0.4), defender));
    const ready = stateOf(applyControl(second, c, () => 0.99));
    const scored = stateOf(applyShot(ready, c, false, false, draws(0.99, 0.3), keeper));
    expect(scored.overview!.events.find((e) => e.kind === "goal")).toMatchObject({ assistId: "b", actorId: "c" });
});
