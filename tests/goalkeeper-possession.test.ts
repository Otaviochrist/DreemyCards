import { botAction, advanceBotAction } from "../src/rp/streetBots";
import { withStreetBots } from "../src/rp/streetRoster";
import { applyHeaderSave, applyPass, applySetPiece, applyShot } from "../src/rp/engine";
import { finishShot, isolatedShot } from "../src/rp/matchState";
import { toSideView, fromSideView } from "../src/rp/streetEngine";
import { emptyDice, streetKickoffState, type SheetView } from "../src/rp/types";
const a: SheetView = { id: "a", discordId: "a", position: "ca", dice: emptyDice(), fintas: 3, skillId: null, trained: [] };
const g: SheetView = { ...a, id: "g", discordId: "g", position: "gk" };
const d: SheetView = { ...a, id: "d", discordId: "d", position: "zag" };
const base = () => ({ ...streetKickoffState("m", "a", "g", ["a"], ["g"], 0), sector: 5, deadBall: null });
const draw = (n: number) => (n - 0.5) / 12;
function draws(...samples: number[]) {
    return () => {
        const n = samples.shift();
        if (n === undefined) throw Error("Rolagem extra");
        return n;
    };
}
it.each([5, 6, 7])("tiro de meta após chute em %s começa no 1/7", (sector) => {
    expect(isolatedShot({ ...base(), sector }, false)).toMatchObject({ sector: 1, deadBall: "goalkick", possession: "npc" });
    expect(isolatedShot({ ...base(), sector }, true)).toMatchObject({ sector: 8 - sector, deadBall: null });
});
it.each(["home", "away"] as const)("goleiro de %s segura no 1/7 e lança para o 3/7", (side) => {
    const initial = { ...base(), possession: side === "home" ? ("npc" as const) : ("human" as const) };
    const view = toSideView(initial, side === "home" ? "away" : "home");
    const result = applyHeaderSave(view, a, 8, draws(draw(10)), g);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const canonical = fromSideView(result.state, side === "home" ? "away" : "home", initial);
    expect(canonical.sector).toBe(1);
    expect(canonical.ballHolder).toEqual({ kind: "sheet", sheetId: "g", controllerId: "g" });
    const keeperView = toSideView(canonical, side);
    const launched = applySetPiece(keeperView, g, "gkLaunch", draws(draw(10)), null, { kind: "sheet", sheetId: "d", controllerId: "d" });
    expect(launched.ok && launched.state).toMatchObject({ sector: 3, needsControl: true, aerial: true, ballHolder: { sheetId: "d" } });
});
it("recuperação do marcador conserva setor invertido e prende a bola à ficha que desarmou", () => {
    const r = applyShot({ ...base(), sector: 6 }, a, false, false, draws(draw(2), draw(5)), null, d);
    expect(r.ok && r.state).toMatchObject({
        sector: 2,
        possession: "npc",
        ballHolder: { sheetId: "d", controllerId: "d" },
        deadBall: null,
    });
});
it("interceptação do passe também registra o portador correto", () => {
    const r = applyPass(base(), { ...a, position: "mc" }, "short", null, draws(draw(5), draw(10)), d);
    expect(r.ok && r.state).toMatchObject({ ballHolder: { sheetId: "d" }, possession: "npc", sector: 3 });
});
it("empate do goleiro continua escanteio e gol continua saída do meio", () => {
    expect(finishShot(base(), 8, 8)).toMatchObject({ deadBall: "corner", sector: 5 });
    expect(finishShot(base(), 10, 8)).toMatchObject({ deadBall: "kickoff", sector: 4 });
});

it("goleiro automático que segura lança do1/7 ao3/7", () => {
    const initial = withStreetBots(streetKickoffState("m", "a", "npc:away", ["a"], [], 0), [a]);
    const keeper = initial.npcRosters!.away.find((sheet) => sheet.position === "gk")!;
    const held = applyHeaderSave({ ...initial, sector: 5, deadBall: null }, a, 8, draws(draw(10)), keeper);
    if (!held.ok) throw new Error(held.error);
    const state = fromSideView(held.state, "home", initial);
    expect(botAction(state)).toEqual({ kind: "setPiece", piece: "gkLaunch" });
    const next = advanceBotAction(state, [a], () => 0.8, Date.now() + 20000);
    expect(next!.state).toMatchObject({ sector: 3, needsControl: true, aerial: true });
});
