/**
 * DEFEITOS CONHECIDOS (auditoria completa de 2026-11-13). Estes testes afirmam defeitos que ainda existem,
 * não o comportamento desejado: quem corrigir um deles deve inverter a asserção junto com a correção.
 */
import { applyDribble } from "../../../rp/engine";
import { emptyDice, streetKickoffState, type SheetView } from "../../../rp/types";
import { MINIMA } from "../../../config/rp";
import { readMatchState } from "../../../rp/stateJson";
import { tickOffensive } from "../../../rp/matchState";

function sheet(id: string, position: SheetView["position"]): SheetView {
    return { id, discordId: id, position, dice: emptyDice(12), fintas: 3, skillId: null, trained: [] };
}

test("R07 [defeito conhecido]: drible vence com 3 no desempate apesar da mínima 8", () => {
    const state = { ...streetKickoffState("m", "h", "a", ["h"], ["a"], 0), deadBall: null, phase: "await_dribble" as const };
    const samples = [9.1 / 12, 9.1 / 12, 2.1 / 12, 1.1 / 12];
    const result = applyDribble(state, sheet("h", "mc"), "avancar", () => samples.shift() ?? 0.9, sheet("a", "zag"));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.state.phase).toBe("open");
    expect(result.state.possession).toBe("human");
    expect(result.text).toContain("3 vs 2");
    expect(MINIMA.avancar).toBe(8);
});

test("R09 [defeito conhecido]: leitor aceita estado parcial e o contador vira NaN", () => {
    const parsed = readMatchState({ sector: 999, humanGoals: -3, npcGoals: 0.5, half: 1, possession: "human", phase: "open" });
    if (!parsed) throw new Error("O leitor deveria aceitar este estado parcial (é o defeito).");
    expect(Number.isNaN(tickOffensive(parsed).offensiveThisHalf)).toBe(true);
});
