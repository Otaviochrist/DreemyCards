import { cardForRoll, recordFoul } from "../src/rp/discipline";
import { effectiveDie, totalRoll } from "../src/rp/dice";
import { applyDefend, applyHeader, applyKeeperAngle, applyPass, applySetPiece } from "../src/rp/engine";
import { formatRpAction, sampledActionTotal } from "../src/rp/actionUi";
import { activeBots, activeHumans, botDefender, withStreetBots } from "../src/rp/streetRoster";
import { advanceBotAction, BOT_ACTION_MS } from "../src/rp/streetBots";
import { fromSideView, resolveStreetPending, runStreetAction, streetDefenderFor, toSideView, withPending } from "../src/rp/streetEngine";
import { emptyDice, streetKickoffState, type SheetView, type StreetMatchState } from "../src/rp/types";
import { keeper } from "../src/competitions/penalties";

const attacker: SheetView = { id: "a", discordId: "a", position: "ca", dice: emptyDice(12), fintas: 3, skillId: null, trained: [] };
const defender: SheetView = { ...attacker, id: "b", discordId: "b", position: "zag" };
const base = (extra: Partial<StreetMatchState> = {}): StreetMatchState => ({
    ...streetKickoffState("m", "a", "b", ["a"], ["b"], 0),
    deadBall: null,
    ballHolder: { kind: "sheet", sheetId: "a", controllerId: "a" },
    ...extra,
});
function draws(...values: number[]) {
    return jest.fn(() => {
        const value = values.shift();
        if (value === undefined) throw new Error("Unexpected extra roll");
        return value;
    });
}
const sample = (roll: number, die = 12) => (roll - 0.5) / die;

it("expands d12+2 to every face 1–14 without adding to the drawn result", () => {
    expect(effectiveDie(12, 2)).toBe(14);
    for (let roll = 1; roll <= 14; roll++) expect(totalRoll(12, 2, () => sample(roll, 14))).toEqual({ raw: roll, total: roll });
    const sheet = { ...attacker, skillId: "forca_cabeceio" as const };
    const state = base({ needsControl: true, aerial: true });
    expect(sampledActionTotal({ kind: "header", header: "dominio" }, sheet, state, 0)).toBe(1);
    expect(sampledActionTotal({ kind: "header", header: "dominio" }, sheet, state, 0.999)).toBe(14);
    expect(formatRpAction({ kind: "header", header: "dominio" }, sheet, state, state, "")).toContain("d14 (+2 faces)");
    const result = applyHeader(state, sheet, "dominio", draws(0.999, sample(4)), defender);
    expect(result.ok && result.text).toContain("14");
});

it.each([
    ["desarme", 1, 30, 70, 0],
    ["desarme", 2, 5, 50, 45],
    ["desarme", 3, 0, 25, 75],
    ["carrinho", 1, 70, 30, 0],
    ["carrinho", 2, 30, 60, 10],
    ["carrinho", 3, 10, 65, 25],
    ["carrinho", 4, 0, 50, 50],
    ["carrinho", 5, 0, 25, 75],
    ["carrinho", 6, 0, 0, 100],
    ["cabeceio", 1, 0, 100, 0],
    ["cabeceio", 2, 0, 0, 100],
    ["cabeceio", 3, 0, 0, 100],
] as const)("matches approved probabilities for %s roll %s", (kind, roll, red, yellow, none) => {
    const counts = { red: 0, yellow: 0, none: 0 };
    for (let i = 0; i < 100; i++) counts[cardForRoll(kind, roll, () => (i + 0.5) / 100)!]++;
    expect(counts).toEqual({ red, yellow, none });
});
it.each([
    ["desarme", 4],
    ["carrinho", 7],
    ["cabeceio", 4],
] as const)("does not draw a card for clean %s roll %s", (kind, roll) => {
    const random = draws();
    expect(cardForRoll(kind, roll, random)).toBeNull();
    expect(random).not.toHaveBeenCalled();
});
it("uses exact threshold boundaries without overlapping red/yellow/none", () => {
    expect(cardForRoll("desarme", 2, () => 0.049999)).toBe("red");
    expect(cardForRoll("desarme", 2, () => 0.05)).toBe("yellow");
    expect(cardForRoll("desarme", 2, () => 0.55)).toBe("none");
});

it.each([1, 4, 5, 6, 7])("keeps the foul at contact sector %s and the attack's possession", (sector) => {
    const result = applyPass(base({ sector }), attacker, "short", null, draws(0, sample(2), 0.99), defender);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.state).toMatchObject({
        sector,
        possession: "human",
        deadBall: sector >= 6 ? "pen" : "fk",
        offensiveThisHalf: 1,
        needsControl: false,
    });
    expect(result.state.lastFoul).toMatchObject({ offenderId: "b", roll: 2, card: "none" });
});
it("uses expanded defense roll for both contact and result, rather than a base roll + skill", () => {
    const sheet = { ...defender, skillId: "desarmes_calibrados" as const };
    const result = applyPass(base(), attacker, "short", null, draws(0.9, 0, 0.99), sheet);
    expect(result.ok && result.state.lastFoul).toMatchObject({ roll: 1, card: "yellow" });
});
it("a second yellow expels, survives side mirrors and halftime, and blocks actions and reception", () => {
    let state = recordFoul(base(), "b", "desarme", 1, "yellow") as StreetMatchState;
    state = recordFoul(state, "b", "carrinho", 4, "yellow") as StreetMatchState;
    expect(state.discipline?.b).toEqual({ yellows: 2, sentOff: true });
    expect(state.lastFoul).toMatchObject({ secondYellow: true, card: "red" });
    expect(streetDefenderFor(state, [attacker, defender], "desarme")).toBeNull();
    expect(activeHumans(state, "away")).toEqual([]);
    const view = toSideView({ ...state, possession: "npc", ballHolder: null }, "away");
    expect(applyPass(view, defender, "short", null).ok).toBe(false);
    expect(applyKeeperAngle({ ...view, possession: "npc", sector: 6 }, { ...defender, position: "gk" }).ok).toBe(false);
    expect(runStreetAction(state, attacker, { kind: "pass", pass: "short" }, () => 0.5, null, false, defender).ok).toBe(false);
    const next = applyPass({ ...state, offensiveThisHalf: 20, sector: 3 }, attacker, "short", null, draws(0.8, 0.8));
    if (!next.ok) throw new Error(next.error);
    expect(fromSideView(next.state, "home", state)).toMatchObject({ half: 2, discipline: { b: { yellows: 2, sentOff: true } } });
});
it("rejects an expelled teammate rolling in place of the selected defender", () => {
    const pending = withPending(base({ discipline: { b: { yellows: 0, sentOff: true } } }), { side: "away", sheet: defender }, "a", {
        kind: "pass",
        pass: "short",
    });
    expect(resolveStreetPending(pending, attacker, defender, "desarme").ok).toBe(false);
});
it.each(["dominio", "passe", "chute"] as const)("checks defensive heading contact for %s with the heading die", (header) => {
    const sheet = { ...defender, dice: { ...emptyDice(20), cabeceio: 12 } };
    const result = applyHeader(base({ sector: 6, needsControl: true, aerial: true }), attacker, header, draws(0.05, 0), sheet);
    expect(result.ok && result.state).toMatchObject({
        deadBall: "pen",
        discipline: { b: { yellows: 1, sentOff: false } },
        offensiveThisHalf: header === "dominio" ? 0 : 1,
    });
});
it.each(["desarme", "carrinho"] as const)("gives the PvE foul to the NPC attack for %s", (kind) => {
    const result = applyDefend(base({ possession: "npc", sector: 6 }), defender, kind, draws(0.9, 0, 0));
    expect(result.ok && result.state).toMatchObject({ possession: "npc", deadBall: "pen", discipline: { b: { sentOff: true } } });
});
it.each(["win", "lose", "foul", "failedAttack"] as const)("carrinho burns exactly one extra action: %s", (outcome) => {
    const state = base({ phase: "await_dribble", sector: 5, offensiveThisHalf: 1 });
    const pending = withPending(state, { side: "away", sheet: defender }, "a", { kind: "dribble", dribble: "caneta" });
    pending.pendingAction!.attackSample = outcome === "failedAttack" || outcome === "foul" ? 0 : outcome === "win" ? 0.8 : 0.99;
    const random = outcome === "foul" ? draws(sample(2), 0.99) : draws(sample(outcome === "lose" ? 7 : 12));
    const result = resolveStreetPending(pending, attacker, defender, "carrinho", random);
    if (!result.ok) throw new Error(result.error);
    expect(result.state.offensiveThisHalf).toBe(2);
    if (outcome === "foul") expect(result.state.deadBall).toBe("fk");
    if (outcome === "lose") expect(result.state.possession).toBe("human");
    if (outcome === "win") expect(result.state.possession).toBe("npc");
    expect(random).toHaveBeenCalledTimes(outcome === "foul" ? 2 : 1);
});
it("adds the extra carrinho turn to a normal pass without an artificial duel bonus", () => {
    const result = applyPass(base(), attacker, "short", null, draws(0.9, sample(9)), defender, "carrinho");
    expect(result.ok && result.state).toMatchObject({ possession: "human", offensiveThisHalf: 2, needsControl: true });
});
it("retains a foul restart when the carrinho crosses 21, then scores before ending", () => {
    const result = applyPass(
        base({ half: 2, sector: 6, offensiveThisHalf: 20 }),
        attacker,
        "short",
        null,
        draws(0, sample(6)),
        defender,
        "carrinho",
    );
    if (!result.ok) throw new Error(result.error);
    expect(result.state).toMatchObject({ offensiveThisHalf: 22, deadBall: "pen", lastAttack: true, phase: "dead" });
    const penalty = applySetPiece(result.state, attacker, "pen", draws(0.99, 0), defender);
    expect(penalty.ok && penalty.state).toMatchObject({ phase: "ended", humanGoals: 1, offensiveThisHalf: 23 });
});
it("also retains a low-sector foul restart when the extra turn crosses the limit", () => {
    const result = applyPass(
        base({ half: 2, sector: 3, offensiveThisHalf: 20 }),
        attacker,
        "short",
        null,
        draws(0, sample(6)),
        defender,
        "carrinho",
    );
    expect(result.ok && result.state).toMatchObject({ lastAttack: true, deadBall: "fk", phase: "dead", offensiveThisHalf: 22 });
});
it("shows the angle as a face modifier and still allows a save roll of 1", () => {
    const state = base({ keeperAngle: { side: "human", modifier: 1 } });
    const sheet = { ...defender, position: "gk" as const };
    const action = { kind: "defense" as const, defense: "desarme" as const, attr: "defesaGk" as const };
    expect(sampledActionTotal(action, sheet, state, 0)).toBe(1);
    expect(sampledActionTotal(action, sheet, state, 0.999)).toBe(13);
    expect(formatRpAction(action, sheet, state, state, "")).toContain("d13 (+1 faces)");
});

it("keeps seven original slots and never replenishes expelled humans or bots after serialization", () => {
    let state = withStreetBots(base(), [attacker, defender]);
    state = recordFoul(state, "b", "desarme", 1, "red") as StreetMatchState;
    state = recordFoul(state, "npc:away:0", "desarme", 1, "red") as StreetMatchState;
    const restored = withStreetBots(JSON.parse(JSON.stringify(state)), [attacker, defender]);
    expect(restored.npcRosters?.away).toHaveLength(6);
    expect(activeBots(restored, "away")).toHaveLength(5);
    expect(botDefender(restored, "away", "defesaGk")?.discordId).not.toBe("npc:away:0");
});
it("a red for the only human leaves bots to attack and still waits for human opposition", () => {
    const state = base({ possession: "npc", ballHolder: null, discipline: { b: { yellows: 0, sentOff: true } } });
    const step = advanceBotAction(state, [attacker, defender], draws(0.9));
    expect(step?.state).toMatchObject({ phase: "open", pendingSide: "home", pendingControllerId: "a" });
    expect(step?.state.pendingAction?.actorId).toMatch(/^npc:away:/);
    expect(step?.state.npcRosters?.away).toHaveLength(6);
    const bot = activeBots(step!.state, "away").find((s) => s.discordId === step!.state.pendingAction!.actorId)!;
    const resolved = resolveStreetPending(step!.state, bot, attacker, "desarme", draws(0.4));
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) throw new Error(resolved.error);
    const again = advanceBotAction(resolved.state, [attacker, defender], draws(0.9), Date.now() + BOT_ACTION_MS + 1);
    expect(again?.state.needsControl).toBe(false);
    expect(again?.state.endedReason).not.toBe("wo");
});
it("continues bot versus bot after both humans are expelled, without fresh slots", () => {
    const state = base({ ballHolder: null, discipline: { a: { yellows: 2, sentOff: true }, b: { yellows: 2, sentOff: true } } });
    const step = advanceBotAction(state, [attacker, defender], draws(0.9, 0.4));
    expect(step?.state).toMatchObject({ pendingAction: null, needsControl: true, offensiveThisHalf: 1 });
    expect(step?.state.npcRosters?.home).toHaveLength(6);
    expect(advanceBotAction(step!.state, [attacker, defender], draws(), step!.state.lastBotActionAt)).toBeNull();
    const controlled = advanceBotAction(step!.state, [attacker, defender], draws(0.9), step!.state.lastBotActionAt! + BOT_ACTION_MS);
    expect(controlled?.state).toMatchObject({ needsControl: false, offensiveThisHalf: 1 });
});
it("cards the actual defending bot and excludes it from the next response", () => {
    const state = base({ ballHolder: null, discipline: { a: { yellows: 0, sentOff: true }, b: { yellows: 0, sentOff: true } } });
    const step = advanceBotAction(state, [attacker, defender], draws(0.9, 0, 0));
    const id = step!.state.lastFoul!.offenderId;
    expect(id).toMatch(/^npc:away:/);
    expect(step!.state.discipline?.[id].sentOff).toBe(true);
    expect(botDefender(step!.state, "away", "desarme")?.discordId).not.toBe(id);
});
it("does not automate the offense while an eligible human is still on the side", () => {
    expect(advanceBotAction(base(), [attacker, defender], draws())).toBeNull();
});
it("does not return an expelled goalkeeper for a competition shootout", () => {
    const sheet = { ...defender, position: "gk" as const };
    const state = base({ discipline: { b: { yellows: 2, sentOff: true } } });
    state.competition = {
        fixtureId: "f",
        guildId: "g",
        homeName: "H",
        awayName: "A",
        npcConst: { home: 0, away: 0 },
        sheets: { a: attacker, b: sheet },
        decisive: true,
        extraTime: false,
        baseline: { home: 0, away: 0 },
    };
    expect(keeper(state, "away").discordId).toMatch(/^npc:away:/);
});
