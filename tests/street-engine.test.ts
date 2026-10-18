import { emptyDice, streetKickoffState } from "../src/rp/types";
import {
    fromSideView,
    resolveStreetPending,
    runStreetAction,
    streetCanRepeatRotation,
    streetDefenderFor,
    streetPendingExpired,
    toSideView,
    withPending,
} from "../src/rp/streetEngine";
import type { SheetView, StreetMatchState } from "../src/rp/types";

function sheet(discordId: string, position: SheetView["position"], value = 12): SheetView {
    return { id: `sheet-${discordId}`, discordId, position, dice: emptyDice(value), fintas: 3, skillId: null, trained: [] };
}

function openPlay(overrides: Partial<StreetMatchState> = {}): StreetMatchState {
    return { ...streetKickoffState("m1", "home", "away", ["home"], ["away"], 0), deadBall: null, ...overrides };
}

describe("street engine", () => {
    it("mirrors possession and score for the away side and restores them", () => {
        const state = openPlay({ possession: "npc", humanGoals: 2, npcGoals: 1 });
        const view = toSideView(state, "away");
        expect(view.possession).toBe("human");
        expect([view.humanGoals, view.npcGoals]).toEqual([1, 2]);
        expect(fromSideView(view, "away", state)).toMatchObject({ possession: "npc", humanGoals: 2, npcGoals: 1 });
    });

    it("lets the away side act on the ball through its own view", () => {
        const state = openPlay({ possession: "npc" });
        expect(runStreetAction(state, sheet("away", "mc"), { kind: "pass", pass: "short" }).ok).toBe(false);
        expect(runStreetAction(toSideView(state, "away"), sheet("away", "mc"), { kind: "pass", pass: "short" }, () => 0.5).ok).toBe(true);
    });

    it("allows the only human on a side to act again when NPCs fill the team", () => {
        const state = openPlay({ lastActorKey: "s:sheet-home" });
        expect(streetCanRepeatRotation(state, "home")).toBe(true);
        expect(streetCanRepeatRotation({ ...state, homePlayers: ["home", "home-2"] }, "home")).toBe(false);
    });

    it("picks the sector defender of the side without the ball, or the goalkeeper for saves", () => {
        const state = openPlay({ sector: 4, homePlayers: ["home", "home-2"], awayPlayers: ["away", "away-2"] });
        const sheets = [sheet("home", "mc"), sheet("away", "mc")];
        expect(streetDefenderFor(state, sheets, "desarme")?.sheet.discordId).toBe("away");
        expect(streetDefenderFor(state, sheets, "defesaGk")).toBeNull();
        expect(streetDefenderFor(state, [sheet("home", "mc"), sheet("away", "gk")], "defesaGk")?.sheet.discordId).toBe("away");
        expect(streetDefenderFor(state, [sheet("home", "mc"), sheet("away", "ca")], "desarme")).toBeNull();
    });

    it("expires a pending reaction after three minutes", () => {
        const pending = withPending(openPlay(), { side: "away", sheet: sheet("away", "mc") }, "home", { kind: "pass", pass: "short" }, 1);
        expect(streetPendingExpired(pending, 180_000)).toBe(false);
        expect(streetPendingExpired(pending, 180_001)).toBe(true);
    });

    it("resolves the queued pass against the human defender's sheet", () => {
        const pending = withPending(openPlay(), { side: "away", sheet: sheet("away", "mc") }, "home", { kind: "pass", pass: "short" }, 1);
        const result = resolveStreetPending(pending, sheet("home", "mc", 4), sheet("away", "mc", 20), "desarme", () => 0.99);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.state.possession).toBe("npc");
        expect(result.state.pendingAction).toBeNull();
    });

    it("gives the free kick to the attacking side when the tackle is a foul", () => {
        const pending = withPending(
            openPlay({ possession: "npc", phase: "await_dribble" }),
            { side: "home", sheet: sheet("home", "zag") },
            "away",
            { kind: "dribble", dribble: "avancar" },
            1,
        );
        const result = resolveStreetPending(pending, sheet("away", "mc"), sheet("home", "zag", 4), "carrinho", () => 0);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.state).toMatchObject({ possession: "npc", deadBall: "fk", phase: "dead" });
    });
});
