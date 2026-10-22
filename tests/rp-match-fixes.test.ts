import { applyDribble, applyPass, applyRun, applySetPiece, applyShot, validateAction } from "../src/rp/engine";
import { breakTie } from "../src/rp/dice";
import { acceptNarrator, inviteNarrator, newNarration } from "../src/rp/narration";
import { botAction } from "../src/rp/streetBots";
import { botActor, withStreetBots } from "../src/rp/streetRoster";
import { oppositionAttr, runStreetAction, streetDefenderForAction } from "../src/rp/streetEngine";
import { emptyDice, streetKickoffState, type SheetView, type StreetMatchState } from "../src/rp/types";

const attacker: SheetView = { id: "a", discordId: "a", position: "ca", dice: emptyDice(12), fintas: 3, skillId: null, trained: [] };
const zag: SheetView = { ...attacker, id: "b", discordId: "b", position: "zag" };
const keeper: SheetView = { ...attacker, id: "k", discordId: "k", position: "gk" };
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

describe("tie reroll", () => {
    it("rerolls ties and lets the attacker win at the cap", () => {
        expect(breakTie(5, 5, () => ({ attack: 9, defense: 4 }))).toEqual({ attack: 9, defense: 4, rerolls: 1, attackerWins: true });
        expect(breakTie(5, 5, () => ({ attack: 3, defense: 8 })).attackerWins).toBe(false);
        expect(breakTie(5, 5, () => ({ attack: 2, defense: 2 }), 3)).toMatchObject({ rerolls: 3, attackerWins: true });
    });
    it("rerolls a dribble tie instead of giving it to the defender", () => {
        const run = applyRun(base(), attacker, draws(0.9));
        if (!run.ok) throw new Error(run.error);
        const result = applyDribble(run.state, attacker, "caneta", draws(0.5, 0.5, 0.9, 0.4), zag);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.text).toContain("nova rolagem");
        expect(result.state).toMatchObject({ possession: "human", phase: "open" });
    });
});

describe("line defender against shots", () => {
    it("asks the line defender, not the keeper, to answer a shot", () => {
        expect(oppositionAttr({ kind: "shot", placed: false })).toBe("desarme");
        const state = base({ sector: 7, homePlayers: ["a"], awayPlayers: ["b", "k"] });
        expect(streetDefenderForAction(state, [attacker, zag, keeper], { kind: "shot", placed: false })?.sheet.discordId).toBe("b");
    });
    it("blocks the shot when the tackle wins", () => {
        const result = applyShot(base({ sector: 7 }), attacker, false, false, draws(0.6, 0.95), null, zag);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.state).toMatchObject({ possession: "npc", deadBall: null, humanGoals: 0 });
        expect(result.text).toContain("travado");
    });
    it("sends the shot to the keeper when it beats the tackle", () => {
        const result = applyShot(base({ sector: 7 }), attacker, false, false, draws(0.95, 0.4, 0), keeper, zag);
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.state.humanGoals).toBe(1);
    });
    it("defers the keeper save in street matches after beating the tackle", () => {
        const result = runStreetAction(base({ sector: 7 }), attacker, { kind: "shot", placed: false }, draws(0.95, 0.4), zag);
        expect(result.ok).toBe(true);
        if (result.ok) expect(result).toMatchObject({ headerShot: 12, deferredFrom: "shot" });
    });
});

describe("free kicks", () => {
    const fk = (sector: number) => base({ sector, deadBall: "fk", phase: "dead", ballHolder: null, lastActorKey: "s:a" });
    it("only allows a direct free kick shot from sectors 5 to 7", () => {
        expect(applySetPiece(fk(4), attacker, "fk", draws(0.99, 0)).ok).toBe(false);
        expect(applySetPiece(fk(6), attacker, "fk", draws(0.99, 0)).ok).toBe(true);
    });
    it("accepts a pass as the free kick, by the fouled player too", () => {
        expect(validateAction(fk(3), { kind: "pass", pass: "short" })).toBeNull();
        const pass = applyPass(fk(3), attacker, "short", null, draws(0.8, 0.3));
        expect(pass.ok).toBe(true);
        if (pass.ok) expect(pass.state.deadBall).toBeNull();
        expect(validateAction(fk(3), { kind: "run" })).not.toBeNull();
    });
    it("makes bots pass free kicks outside the shooting sectors", () => {
        expect(botAction(fk(3))).toEqual({ kind: "pass", pass: "short" });
        expect(botAction(fk(6))).toEqual({ kind: "setPiece", piece: "fk" });
    });
});

describe("goal kick", () => {
    it("is taken by the real goalkeeper bot, not by the last ball holder", () => {
        const state = withStreetBots(streetKickoffState("m", "a", "b", ["a"], ["b"], 0), [attacker, zag]);
        const field = state.npcRosters!.home.find((s) => s.position !== "gk")!;
        const goalkeeper = state.npcRosters!.home.find((s) => s.position === "gk")!;
        const kicker = botActor(
            { ...state, ballHolder: { kind: "sheet", sheetId: field.id, controllerId: field.discordId } },
            "home",
            true,
        );
        expect(kicker?.discordId).toBe(goalkeeper.discordId);
    });
});

describe("batch narrator invitations", () => {
    it("assigns every invited NPC on a single acceptance", () => {
        const n = newNarration(["a"], ["b"]);
        const { state, token } = inviteNarrator(n, ["npc:home:0", "npc:home:2"], "narrator", "a", 0);
        const accepted = acceptNarrator(state, token, "narrator", 1);
        expect(accepted.assignments).toEqual({ "npc:home:0": "narrator", "npc:home:2": "narrator" });
        expect(accepted.invitations).toEqual({});
    });
    it("still accepts invitations saved before batch invites", () => {
        const n = {
            ...newNarration(["a"], ["b"]),
            invitations: { t: { npcId: "npc:home:1", userId: "x", invitedBy: "a", expiresAt: 10 } },
        };
        expect(acceptNarrator(n, "t", "x", 1).assignments).toEqual({ "npc:home:1": "x" });
    });
    it("rejects mixing NPCs from both sides", () => {
        expect(() => inviteNarrator(newNarration(["a"], ["b"]), ["npc:home:0", "npc:away:0"], "x", "a")).toThrow();
    });
});
