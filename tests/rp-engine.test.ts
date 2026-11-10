import { ACTIONS_PER_HALF, MINIMA, WO_MS } from "../src/config/rp";
import { npcDie, positionDie, resolveGk, resolvePass } from "../src/rp/dice";
import { applyDefend, applyDribble, applyFitness, applyHeaderSave, applyKeeperAngle } from "../src/rp/engine";
import {
    applyDominar,
    completePass,
    failRun,
    finishShot,
    isolatedShot,
    legalHeader,
    legalShot,
    loseDribbleAfterRun,
    succeedRun,
    tickOffensive,
    settlePeriod,
    woIfStale,
} from "../src/rp/matchState";
import { actorKey, emptyDice, kickoffState, type ActorRef, type SheetView } from "../src/rp/types";

const player: ActorRef = { kind: "sheet", sheetId: "p1", controllerId: "u1" };

it("persiste um encerramento por W.O. ao tentar driblar depois de 24h", () => {
    const state = { ...kickoffState("f", 0), phase: "await_dribble" as const, deadBall: null, lastActionAt: Date.now() - WO_MS };
    const sheet: SheetView = { id: "p1", discordId: "u1", position: "p", dice: emptyDice(), fintas: 3, skillId: null, trained: [] };
    const result = applyDribble(state, sheet, "caneta", () => 0.5);
    expect(result.ok).toBe(true);
    expect(result.state).toMatchObject({ phase: "ended", endedReason: "wo" });
});

it.each(["defesa", "ângulo", "cabeceio"])("encerra por W.O. antes de resolver %s atrasado, sem alterar o placar", (kind) => {
    const state = { ...kickoffState("f", 0), possession: "npc" as const, sector: 7, deadBall: null, lastActionAt: Date.now() - WO_MS };
    const sheet: SheetView = { id: "gk", discordId: "keeper", position: "gk", dice: emptyDice(), fintas: 3, skillId: null, trained: [] };
    const result =
        kind === "defesa"
            ? applyDefend(state, sheet, "desarme", () => 0.5)
            : kind === "ângulo"
              ? applyKeeperAngle(state, sheet, () => 0.5)
              : applyHeaderSave(state, sheet, 17, () => 0, null);
    expect(result.ok).toBe(true);
    expect(result.state).toMatchObject({ phase: "ended", endedReason: "wo", humanGoals: 0, npcGoals: 0 });
});

describe("rp dice", () => {
    it("uses the same constant-based NPC die independently of the human attribute", () => {
        expect(npcDie(12, 0)).toBe(12);
        expect(npcDie(16, 1)).toBe(13);
        expect(npcDie(17, 0)).toBe(12);
    });

    it("applies off-position penalty with a floor of 11", () => {
        expect(positionDie(15, true)).toBe(15);
        expect(positionDie(15, false)).toBe(13);
        expect(positionDie(12, false)).toBe(11);
    });

    it("resolves pass into complete, intercept or out", () => {
        expect(resolvePass(5, MINIMA.passeCurto, null)).toBe("complete");
        expect(resolvePass(2, MINIMA.passeCurto, null)).toBe("out");
        expect(resolvePass(8, MINIMA.passeCurto, 9)).toBe("intercept");
        expect(resolvePass(8, MINIMA.passeCurto, 7)).toBe("complete");
    });

    it("treats GK tie as corner and +1 as a held save", () => {
        expect(resolveGk(9, 8)).toBe("goal");
        expect(resolveGk(9, 9)).toBe("corner");
        expect(resolveGk(9, 10)).toBe("held");
    });
});

describe("rp match clock", () => {
    it("counts only offensive ticks and flips half at 21", () => {
        let state = kickoffState("m1", 0, 1);
        for (let i = 0; i < ACTIONS_PER_HALF - 1; i++) state = tickOffensive(state, 2);
        expect(state.half).toBe(1);
        expect(state.offensiveThisHalf).toBe(ACTIONS_PER_HALF - 1);
        state = settlePeriod(state, tickOffensive(state, 3), 3);
        expect(state.half).toBe(2);
        expect(state.sector).toBe(4);
        expect(state.deadBall).toBe("kickoff");
    });

    it("does not tick the clock on dominar", () => {
        let state = kickoffState("m1", 0, 1);
        state = { ...state, ballHolder: player, needsControl: true, phase: "await_control", deadBall: null };
        const after = applyDominar(state, player, 5, 2);
        expect(after.offensiveThisHalf).toBe(0);
        expect(after.needsControl).toBe(false);
        expect(applyDominar(state, player, 1, 2).possession).toBe("npc");
    });
});

describe("rp actions", () => {
    const base = () => ({ ...kickoffState("m1", 0, 1), ballHolder: player, deadBall: null, phase: "open" as const });

    it("advances on a short pass and requires control", () => {
        const { state, outcome } = completePass(base(), player, "short", 5, null, null, 2);
        expect(outcome).toBe("complete");
        expect(state.sector).toBe(5);
        expect(state.needsControl).toBe(true);
        expect(state.offensiveThisHalf).toBe(1);
    });

    it("turns a failed pass into a throw-in after turnover", () => {
        const { state, outcome } = completePass(base(), player, "short", 1, null, null, 2);
        expect(outcome).toBe("out");
        expect(state.deadBall).toBe("throwin");
        expect(state.possession).toBe("npc");
    });

    it("intercepts when the block roll is higher", () => {
        const { outcome } = completePass(base(), player, "short", 8, 9, null, 2);
        expect(outcome).toBe("intercept");
    });

    it("loses the ball on a failed run, advances before the dribble x1", () => {
        const failed = failRun(base(), player, 2);
        expect(failed.possession).toBe("npc");
        const run = succeedRun(base(), player, 2);
        expect(run.sector).toBe(5);
        expect(run.phase).toBe("await_dribble");
        const lost = loseDribbleAfterRun(run, 3);
        expect(lost.possession).toBe("npc");
        expect(lost.sector).toBe(3);
    });

    it("lets the runner take the follow-up dribble", () => {
        const sheet = {
            id: "p1",
            discordId: "u1",
            position: "mc" as const,
            dice: emptyDice(12),
            fintas: 3,
            skillId: null,
            trained: [],
        };
        const afterRun = { ...succeedRun(base(), player, Date.now()), lastActionAt: Date.now() };
        const dribble = applyDribble(afterRun, sheet, "avancar", () => 0.99);
        expect(dribble.ok).toBe(true);
    });

    it("only allows placed shots in sector 5 and headers on aerial balls", () => {
        expect(legalShot({ ...base(), sector: 5 }, true)).toBe(true);
        expect(legalShot({ ...base(), sector: 6 }, true)).toBe(false);
        expect(legalShot({ ...base(), sector: 6 }, false)).toBe(true);
        expect(legalHeader({ ...base(), aerial: true, needsControl: true })).toBe(true);
        expect(legalHeader({ ...base(), aerial: false, needsControl: true })).toBe(false);
    });

    it("sends isolated shots to a goal kick when the centre-back lets it go", () => {
        const state = isolatedShot({ ...base(), sector: 6 }, false, 2);
        expect(state.deadBall).toBe("goalkick");
    });

    it("awards a goal or a corner from the GK margin", () => {
        const goal = finishShot({ ...base(), sector: 7 }, 10, 8, 2);
        expect(goal.humanGoals).toBe(1);
        expect(goal.deadBall).toBe("kickoff");
        const corner = finishShot({ ...base(), sector: 7 }, 10, 10, 2);
        expect(corner.deadBall).toBe("corner");
    });

    it("ends the match as a walkover when idle too long", () => {
        const state = woIfStale(base(), 1 + 24 * 60 * 60_000, 24 * 60 * 60_000);
        expect(state.endedReason).toBe("wo");
    });
});

describe("fitness and injury helpers", () => {
    it("drops dice above 14 after two missed officials", () => {
        const dice = emptyDice(16);
        expect(applyFitness(dice, 1).chute).toBe(16);
        expect(applyFitness(dice, 2).chute).toBe(15);
    });
});

describe("actor keys", () => {
    it("keeps sheet and npc identities distinct", () => {
        expect(actorKey(player)).toBe("s:p1");
        expect(actorKey({ kind: "npc", id: "a1", controllerId: "u1" })).toBe("n:a1");
    });
});
