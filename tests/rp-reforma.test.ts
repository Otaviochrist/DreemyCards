import { applyPass, applySetPiece } from "../src/rp/engine";
import { oppositionAttr, resolveStreetPending, streetDefenderForAction, withPending } from "../src/rp/streetEngine";
import { emptyDice, streetKickoffState, type SheetView, type StreetMatchState } from "../src/rp/types";
import { recordAction } from "../src/rp/matchOverview";
import { actionFromInteraction } from "../src/rp/actionUi";
import type { ChatInputCommandInteraction } from "discord.js";

const attacker: SheetView = { id: "a", discordId: "a", position: "ca", dice: emptyDice(), fintas: 3, skillId: null, trained: [] };
const defender: SheetView = { ...attacker, id: "b", discordId: "b", position: "zag" };
const keeper: SheetView = { ...defender, id: "g", discordId: "g", position: "gk" };
const receiver: SheetView = { ...attacker, id: "c", discordId: "c", position: "mc" };
const actor = { kind: "sheet" as const, sheetId: "a", controllerId: "a" };
const base = (): StreetMatchState => ({
    ...streetKickoffState("m", "a", "b", ["a", "c"], ["b", "g"], 0),
    sector: 6,
    deadBall: null,
    ballHolder: actor,
});
const roll = (n: number) => (n - 0.5) / 12;
function draws(...values: number[]) {
    return () => {
        const value = values.shift();
        if (value === undefined) throw new Error("Rolagem inesperada");
        return value;
    };
}
function pendingShot(sample: number) {
    const state = withPending(base(), { side: "away", sheet: defender }, "a", { kind: "shot", placed: false }, 1000, attacker);
    state.pendingAction!.attackSample = sample;
    return state;
}
it.each(["desarme", "carrinho"] as const)("recovers an off-target shot with %s instead of forcing a goal kick", (kind) => {
    const result = resolveStreetPending(pendingShot(roll(2)), attacker, defender, kind, draws(roll(kind === "carrinho" ? 7 : 5)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state).toMatchObject({ possession: "npc", deadBall: null, phase: "open" });
    expect(result.state.overview!.teams.away.recoveries).toBe(1);
    expect(result.state.overview!.teams.home.shots).toBe(1);
    expect(result.state.offensiveThisHalf).toBe(kind === "carrinho" ? 2 : 1);
});
it("ignoring a missed shot uses no defensive roll and gives a goal kick", () => {
    const result = resolveStreetPending(pendingShot(roll(2)), attacker, defender, "ignorar", draws());
    expect(result.ok && result.state).toMatchObject({ possession: "npc", deadBall: "goalkick" });
});
it("ignoring an on-target shot still queues the real keeper save", () => {
    const result = resolveStreetPending(pendingShot(roll(11)), attacker, defender, "ignorar", draws(), 2000, null, {
        side: "away",
        sheet: keeper,
    });
    expect(result.ok && result.state.pendingAction?.action.kind).toBe("headerSave");
    expect(result.ok && result.state.pendingDefenderId).toBe("g");
});
it("ignore cannot bypass a goalkeeper response or a pass duel", () => {
    const s = withPending(base(), { side: "away", sheet: defender }, "a", { kind: "pass", pass: "short" }, 1000, attacker);
    expect(resolveStreetPending(s, attacker, defender, "ignorar").ok).toBe(false);
});
it("a completed pass survives a foul and records both completion and discipline exactly once", () => {
    const result = applyPass(
        { ...base(), sector: 4 },
        attacker,
        "short",
        { kind: "sheet", sheetId: "c", controllerId: "c" },
        draws(0.99, roll(1), 0.99),
        defender,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state).toMatchObject({ deadBall: null, needsControl: true, discipline: { b: { yellows: 1 } } });
    expect(result.state.overview!.teams.home).toMatchObject({ passes: 1, completedPasses: 1 });
    expect(result.state.overview!.teams.away).toMatchObject({ fouls: 1, yellows: 1 });
    expect(result.state.overview!.assist?.toId).toBe("c");
    expect(result.text).toContain("Vantagem aplicada");
});
it("a failed pass with a foul retains the restart", () => {
    const result = applyPass({ ...base(), sector: 4 }, attacker, "short", null, draws(0, roll(1), 0.99), defender);
    expect(result.ok && result.state).toMatchObject({ deadBall: "fk", phase: "dead", possession: "human" });
});
it("shot 11 vs tackle 1 continues, then records the deferred red and goal once after the keeper", () => {
    const first = resolveStreetPending(pendingShot(roll(11)), attacker, defender, "desarme", draws(roll(1), 0), 2000, null, {
        side: "away",
        sheet: keeper,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state.pendingAction?.action.kind).toBe("headerSave");
    expect(first.state.advantageFoul?.offenderId).toBe("b");
    expect(first.state.discipline?.b).toBeUndefined();
    const saved = JSON.parse(JSON.stringify(first.state)) as StreetMatchState; // Restart between tackle and save.
    const result = resolveStreetPending(saved, attacker, keeper, "desarme", draws(roll(4)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state).toMatchObject({ humanGoals: 1, discipline: { b: { sentOff: true } }, deadBall: "kickoff" });
    expect(result.state.advantageFoul).toBeUndefined();
    expect(result.state.overview!.events.map((e) => e.kind)).toEqual(["foul", "red", "goal"]);
    expect(result.state.overview!.teams.home).toMatchObject({ shots: 1, onTarget: 1 });
});
it("a GK launch works after a long pass and permits another long pass after control", () => {
    const launched = applySetPiece(
        { ...base(), ballHolder: null, consecutiveLongPass: true, deadBall: "goalkick" },
        keeper,
        "gkLaunch",
        draws(roll(12)),
        null,
        { kind: "sheet", sheetId: "c", controllerId: "c" },
    );
    expect(launched.ok).toBe(true);
    if (!launched.ok) return;
    expect(launched.state).toMatchObject({ consecutiveLongPass: false, needsControl: true, aerial: true });
    const passed = applyPass(
        { ...launched.state, needsControl: false, aerial: false, lastActorKey: null },
        receiver,
        "long",
        null,
        draws(0.99, roll(4)),
        defender,
    );
    expect(passed.ok).toBe(true);
});
it("free kicks and GK launches never select a tackler; a free-kick pass rolls only the passer", () => {
    const fk = { ...base(), deadBall: "fk" as const };
    expect(streetDefenderForAction(fk, [defender], { kind: "pass", pass: "short" })).toBeNull();
    expect(oppositionAttr({ kind: "setPiece", piece: "fk" })).toBe("defesaFalta");
    expect(oppositionAttr({ kind: "setPiece", piece: "gkLaunch" })).toBeNull();
    expect(applyPass(fk, attacker, "short", null, draws(0.99), defender).ok).toBe(true);
});
it("the goalie slash has an explicit defensive intent rather than starting a launch", () => {
    const i = { commandName: "goleiro", options: { getString: () => "defesa" } } as unknown as ChatInputCommandInteraction;
    expect(actionFromInteraction(i)).toEqual({ kind: "defense", defense: "desarme" });
});
it("an on-target shot produces more pressure than a safe defensive pass", () => {
    const low = { ...base(), sector: 1 };
    const pass = recordAction(low, { ...low, sector: 2 }, attacker, { kind: "pass", pass: "short" }, defender, { completedPass: true });
    const shot = recordAction(base(), { ...base(), possession: "npc" }, attacker, { kind: "shot", placed: false }, keeper, {
        onTarget: true,
    });
    expect(shot.overview!.momentum[0].value).toBeGreaterThan(pass.overview!.momentum[0].value);
    expect(shot.overview!.teams.away.actions).toBe(0);
});
