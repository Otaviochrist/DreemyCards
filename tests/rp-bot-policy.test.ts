import { botAction, advanceBotAction } from "../src/rp/streetBots";
import { npcDie } from "../src/rp/dice";
import { withStreetBots } from "../src/rp/streetRoster";
import { streetKickoffState, emptyDice, type SheetView } from "../src/rp/types";

const human: SheetView = { id: "a", discordId: "a", position: "mc", dice: emptyDice(), fintas: 3, skillId: null, trained: [] };
function state() {
    return { ...streetKickoffState("m", "a", "", ["a"], [], 3), deadBall: null, possession: "npc" as const };
}
it("uses identical base NPC dice in all modes and never scales with the human's training", () => {
    const s = withStreetBots(state(), [human]);
    expect(npcDie(12, 3)).toBe(15);
    expect(npcDie(17, 3)).toBe(15);
    expect(s.npcRosters!.away.every((bot) => bot.dice.passe === npcDie(17, 3))).toBe(true);
});
it("chooses legal passes, runs, placed shots and headers according to the situation", () => {
    const s = state();
    expect(botAction({ ...s, deadBall: "kickoff" })).toEqual({ kind: "pass", pass: "short" });
    expect(botAction({ ...s, offensiveThisHalf: 1 })).toEqual({ kind: "run" });
    expect(botAction({ ...s, offensiveThisHalf: 2 })).toEqual({ kind: "pass", pass: "long" });
    expect(botAction({ ...s, offensiveThisHalf: 2, consecutiveLongPass: true })).toEqual({ kind: "pass", pass: "short" });
    expect(botAction({ ...s, offensiveThisHalf: 2, sector: 5 })).toEqual({ kind: "shot", placed: true });
    expect(botAction({ ...s, aerial: true, needsControl: true, sector: 6 })).toEqual({ kind: "header", header: "chute" });
    expect(botAction({ ...s, phase: "await_dribble", avancarStreak: 2 })).toEqual({ kind: "dribble", dribble: "caneta" });
});
it("never substitutes an expelled NPC or clears the saved rotation to shoot twice", () => {
    const s = withStreetBots(state(), [human]);
    const bot = s.npcRosters!.away.find((b) => b.position === "ca")!;
    s.sector = 6;
    s.ballHolder = { kind: "sheet", sheetId: bot.id, controllerId: bot.discordId };
    s.lastActorKey = `s:${bot.id}`;
    const step = advanceBotAction(s, [human], () => 0.9, 50_000);
    expect(step).not.toBeNull();
    expect(step!.text).toContain("Passe");
    expect(step!.state.npcRosters!.away).toHaveLength(7);
});
