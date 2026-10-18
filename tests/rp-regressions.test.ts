import { applyControl, applyDribble, applyHeader, applyKeeperAngle, applyPass, applyRun, applySetPiece, applyShot } from "../src/rp/engine";
import { completePass } from "../src/rp/matchState";
import { formatRpAction, sampledActionTotal } from "../src/rp/actionUi";
import { fromSideView, oppositionAttr, resolveStreetPending, streetDefenderFor, toSideView, withPending } from "../src/rp/streetEngine";
import { emptyDice, streetKickoffState, type SheetView, type StreetMatchState } from "../src/rp/types";
import { withActionRoll, actionRandom } from "../src/rp/rollRandom";

const attacker: SheetView = { id: "a", discordId: "a", position: "ca", dice: emptyDice(12), fintas: 3, skillId: null, trained: [] };
const defender: SheetView = { ...attacker, id: "b", discordId: "b", position: "gk" };
const actor = { kind: "sheet" as const, sheetId: "a", controllerId: "a" };
const base = (extra: Partial<StreetMatchState> = {}): StreetMatchState => ({
    ...streetKickoffState("m", "a", "b", ["a"], ["b"], 0),
    deadBall: null,
    ballHolder: actor,
    ...extra,
});
const draws =
    (...values: number[]) =>
    () => {
        const value = values.shift();
        if (value === undefined) throw new Error("Unexpected extra roll");
        return value;
    };

it.each([false, true])("allows control of a received ball, aerial=%s", (aerial) => {
    const state = base({ aerial, needsControl: true, phase: "await_control" });
    const result = applyControl(state, attacker, () => 0.8);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state).toMatchObject({ needsControl: false, aerial: false, offensiveThisHalf: 0 });
});
it("rejects control by a player without possession or with the wrong holder", () => {
    expect(applyControl(base({ possession: "npc", needsControl: true }), attacker).ok).toBe(false);
    expect(applyControl(base({ needsControl: true, ballHolder: { kind: "sheet", sheetId: "b", controllerId: "b" } }), attacker).ok).toBe(
        false,
    );
});
it("permits heading a throw-in reception, but rejects ordinary ground balls", () => {
    const lateral = applySetPiece(base({ deadBall: "throwin", phase: "dead", sector: 6 }), attacker, "throwin");
    expect(lateral.ok).toBe(true);
    if (!lateral.ok) return;
    expect(lateral.state).toMatchObject({ sector: 6, hybridReception: true, aerial: false, needsControl: true });
    expect(applyHeader({ ...lateral.state, lastActorKey: null }, attacker, "dominio", draws(0.8, 0.3), defender).ok).toBe(true);
    expect(applyHeader(base({ needsControl: true, aerial: false }), attacker, "dominio").ok).toBe(false);
});
it.each(["short", "long"] as const)("rejects a %s pass instead of a lateral", (pass) => {
    const state = base({ deadBall: "throwin", phase: "dead" });
    expect(applyPass(state, attacker, pass, null).ok).toBe(false);
    expect(state.deadBall).toBe("throwin");
});
it("requires the exact restart and short pass for kickoff", () => {
    const state = base({ deadBall: "kickoff", ballHolder: null });
    expect(applyRun(state, attacker).ok).toBe(false);
    expect(applyPass(state, attacker, "long", null).ok).toBe(false);
    expect(applyPass(state, attacker, "short", null, draws(0.8, 0.3)).ok).toBe(true);
    expect(applySetPiece(base(), attacker, "throwin").ok).toBe(false);
    expect(applySetPiece(base({ deadBall: "throwin" }), attacker, "fk").ok).toBe(false);
    expect(applySetPiece(base({ possession: "npc", deadBall: "throwin" }), attacker, "throwin").ok).toBe(false);
});
it.each([1, 4, 7])("moves failed-pass throw-in one sector before mirroring (%s)", (sector) => {
    const result = completePass(base({ sector }), actor, "short", 1, null, null);
    expect(result.state.sector).toBe(8 - Math.min(7, sector + 1));
    expect(result.state).toMatchObject({ possession: "npc", deadBall: "throwin" });
});
it("requires running, then a human tackle against dribble, without another clock tick", () => {
    expect(applyDribble(base(), attacker, "caneta").ok).toBe(false);
    expect(oppositionAttr({ kind: "run" })).toBeNull();
    expect(oppositionAttr({ kind: "dribble", dribble: "caneta" })).toBe("desarme");
    const run = applyRun(base(), attacker, draws(0.9));
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    expect(run.state).toMatchObject({ phase: "await_dribble", offensiveThisHalf: 1 });
    expect(applyPass(run.state, attacker, "short", null).ok).toBe(false);
    const win = applyDribble(run.state, attacker, "caneta", draws(0.9, 0.3), defender);
    const loss = applyDribble(run.state, attacker, "caneta", draws(0.5, 0.9), defender);
    const fail = applyDribble(run.state, attacker, "caneta", draws(0, 0.3), defender);
    for (const result of [win, loss, fail]) {
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.state.offensiveThisHalf).toBe(1);
    }
    if (win.ok) expect(win.state.phase).toBe("open");
    if (loss.ok) expect(loss.state.possession).toBe("npc");
});
it.each(["passe", "dominio", "chute"] as const)("uses cabeceio for opposition to header %s", (header) => {
    expect(oppositionAttr({ kind: "header", header })).toBe("cabeceio");
    const marker = { ...defender, dice: { ...emptyDice(20), defesaGk: 1 } };
    const result = applyHeader(base({ sector: 6, needsControl: true, aerial: true }), attacker, header, draws(0.8, 0.9), marker);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.possession).toBe("npc");
});
it("queues a second human save after the aerial duel, retaining the fixed shot", async () => {
    const state = base({ sector: 6, needsControl: true, aerial: true, offensiveThisHalf: 20, half: 2 });
    const pending = withPending(state, { side: "away", sheet: defender }, "a", { kind: "header", header: "chute" });
    pending.pendingAction!.attackSample = 0.9;
    const first = resolveStreetPending(pending, attacker, defender, "desarme", draws(0.3), Date.now(), null, {
        side: "away",
        sheet: defender,
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.state).toMatchObject({
        offensiveThisHalf: 20,
        humanGoals: 0,
        pendingControllerId: "b",
        pendingAction: { action: { kind: "headerSave", shotTotal: 11 } },
    });
    expect(oppositionAttr(first.state.pendingAction!.action)).toBe("defesaGk");
    const second = await withActionRoll(0, 0, async () => resolveStreetPending(first.state, attacker, defender, "desarme", actionRandom));
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.state).toMatchObject({ offensiveThisHalf: 21, humanGoals: 1, phase: "ended", pendingAction: null });
});
it("ends immediately on a lost aerial duel without asking the goalkeeper", () => {
    const pending = withPending(
        base({ aerial: true, needsControl: true, sector: 6, half: 2, offensiveThisHalf: 20 }),
        { side: "away", sheet: defender },
        "a",
        { kind: "header", header: "chute" },
    );
    const result = resolveStreetPending(pending, attacker, defender, "desarme", draws(0.5, 0.99), Date.now(), null, {
        side: "away",
        sheet: defender,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state).toMatchObject({ phase: "ended", humanGoals: 0, pendingAction: null });
});
it.each(["desarme", "cabeceio", "defesaGk"] as const)("always selects the human in a friendly 1x1 (%s)", (attr) => {
    expect(streetDefenderFor(base({ sector: 7 }), [attacker, { ...defender, position: "ca" }], attr)?.sheet.discordId).toBe("b");
});
it.each([
    [1, -1],
    [5, -1],
    [6, 0],
    [7, 1],
    [12, 1],
])("uses fixed d12 result %s for angle modifier %s", (roll, modifier) => {
    const state = base({ sector: 6, possession: "npc" });
    const result = applyKeeperAngle(state, { ...defender, dice: emptyDice(25), skillId: "muralha" }, () => (roll - 0.5) / 12);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.keeperAngle).toEqual({ side: "human", modifier });
    expect(result.state.offensiveThisHalf).toBe(0);
    expect(applyKeeperAngle(result.state, defender).ok).toBe(false);
    expect(sampledActionTotal({ kind: "gkOut" }, defender, state, (roll - 0.5) / 12)).toBe(roll);
});
it("restricts the angle to keepers and live attacks in sectors 6/7 and 7/7", () => {
    expect(applyKeeperAngle(base({ possession: "npc", sector: 6 }), attacker).ok).toBe(false);
    expect(applyKeeperAngle(base({ possession: "npc", sector: 5 }), defender).ok).toBe(false);
    expect(applyKeeperAngle(base({ possession: "npc", sector: 7, deadBall: "pen" }), defender).ok).toBe(false);
});
it.each([
    [-1, "goal"],
    [0, "corner"],
    [1, "held"],
] as const)("applies angle %s once to a shot (%s)", (modifier, outcome) => {
    const result = applyShot(
        base({ sector: 6, keeperAngle: { side: "npc", modifier } }),
        attacker,
        false,
        false,
        draws(0.99, 0.99),
        defender,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.keeperAngle).toBeUndefined();
    if (outcome === "goal") expect(result.state.humanGoals).toBe(1);
    if (outcome === "corner") expect(result.state.deadBall).toBe("corner");
    if (outcome === "held") expect(result.state.possession).toBe("npc");
});
it("does not add the angle modifier to penalty saves", () => {
    const state = base({ sector: 7, deadBall: "pen", keeperAngle: { side: "npc", modifier: 1 } });
    const plain = applySetPiece({ ...state, keeperAngle: undefined }, attacker, "pen", draws(0.6, 0.6), defender);
    const angle = applySetPiece(state, attacker, "pen", draws(0.6, 0.6), defender);
    expect(angle.ok).toBe(true);
    if (angle.ok && plain.ok) expect({ ...angle.state, lastActionAt: plain.state.lastActionAt }).toEqual(plain.state);
});
it("mirrors and restores the goalkeeper modifier with team views", () => {
    const state = base({ keeperAngle: { side: "npc", modifier: 1 } });
    const view = toSideView(state, "away");
    expect(view.keeperAngle).toEqual({ side: "human", modifier: 1 });
    expect(fromSideView(view, "away", state).keeperAngle).toEqual(state.keeperAngle);
});
it("preserves a goal at 21/21 before ending the match", () => {
    const result = applyShot(base({ sector: 7, half: 2, offensiveThisHalf: 20 }), attacker, false, false, draws(0.9, 0), defender);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state).toMatchObject({ humanGoals: 1, phase: "ended", offensiveThisHalf: 21 });
});
it("retains the last attack and corner until the subsequent held save", () => {
    const state = base({ sector: 6, half: 2, offensiveThisHalf: 20 });
    const shot = applyShot(state, attacker, false, false, draws(0.6, 0.6), defender);
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    expect(shot.state).toMatchObject({ lastAttack: true, phase: "dead", deadBall: "corner" });
    const corner = applySetPiece(shot.state, attacker, "corner");
    expect(corner.ok).toBe(true);
    if (!corner.ok) return;
    expect(corner.state).toMatchObject({ needsControl: true, aerial: true, lastAttack: true, offensiveThisHalf: 22 });
    const controlled = applyControl({ ...corner.state, lastActorKey: null }, attacker, () => 0.9);
    if (!controlled.ok) throw new Error(controlled.error);
    const held = applyShot(controlled.state, attacker, false, false, draws(0.6, 0.99), defender);
    expect(held.ok).toBe(true);
    if (held.ok) expect(held.state.phase).toBe("ended");
});
it("keeps a sector-5 last pass and control alive until possession is lost", () => {
    const state = base({ sector: 5, half: 2, offensiveThisHalf: 20 });
    const pass = applyPass(state, attacker, "short", null, draws(0.9, 0.3), defender);
    if (!pass.ok) throw new Error(pass.error);
    expect(pass.state).toMatchObject({ lastAttack: true, needsControl: true, phase: "await_control" });
    const lost = applyControl({ ...pass.state, lastActorKey: null }, attacker, () => 0);
    if (!lost.ok) throw new Error(lost.error);
    expect(lost.state.phase).toBe("ended");
});
it("announces halftime and leaves an intact second-half kickoff at sector 4", () => {
    const state = base({ sector: 3, offensiveThisHalf: 20 });
    const result = applyPass(state, attacker, "short", null, draws(0.9, 0.3), defender);
    if (!result.ok) throw new Error(result.error);
    const after = fromSideView(result.state, "home", state);
    expect(after).toMatchObject({ half: 2, sector: 4, deadBall: "kickoff", possession: "npc", needsControl: false, offensiveThisHalf: 0 });
    expect(formatRpAction({ kind: "pass", pass: "short" }, attacker, state, after, result.text)).toContain("Fim do primeiro tempo");
    expect(applyRun(toSideView(after, "away"), defender).ok).toBe(false);
});
it("warns of the last action before 21/21", () => {
    const state = base({ offensiveThisHalf: 20 });
    expect(formatRpAction({ kind: "control" }, attacker, state, state, "Dominou")).toContain("próximo lance é o último");
});
it("finishes the dribble response before closing a last run started below sector 5", () => {
    const state = base({ sector: 4, half: 2, offensiveThisHalf: 20 });
    const run = applyRun(state, attacker, draws(0.9));
    if (!run.ok) throw new Error(run.error);
    expect(run.state).toMatchObject({ phase: "await_dribble", offensiveThisHalf: 21, runStartSector: 4 });
    const dribble = applyDribble(run.state, attacker, "caneta", draws(0.9, 0.3), defender);
    if (!dribble.ok) throw new Error(dribble.error);
    expect(dribble.state).toMatchObject({ phase: "ended", offensiveThisHalf: 21 });
});
it.each(["fk", "pen"] as const)("allows the %s restart during a last attack", (piece) => {
    const state = base({ sector: 6, half: 2, offensiveThisHalf: 21, lastAttack: true, deadBall: piece, phase: "dead" });
    const result = applySetPiece(state, attacker, piece, draws(0.99, 0), defender);
    if (!result.ok) throw new Error(result.error);
    expect(result.state).toMatchObject({ phase: "ended", humanGoals: 1 });
});
it("uses the same tackle roll for its foul check and the dribble opposition", () => {
    const state = base({ phase: "await_dribble", sector: 5, offensiveThisHalf: 1 });
    const pending = withPending(state, { side: "away", sheet: defender }, "a", { kind: "dribble", dribble: "caneta" });
    pending.pendingAction!.attackSample = 0.9;
    const result = resolveStreetPending(pending, attacker, defender, "carrinho", draws(0.6));
    if (!result.ok) throw new Error(result.error);
    expect(result.state).toMatchObject({ possession: "human", phase: "open", offensiveThisHalf: 2 });
});
