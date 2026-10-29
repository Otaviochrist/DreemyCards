import { applyPass, applySetPiece } from "../src/rp/engine";
import { formatRpAction } from "../src/rp/actionUi";
import { resolveStreetPending, withPending } from "../src/rp/streetEngine";
import { withActionRoll, actionRandom } from "../src/rp/rollRandom";
import { emptyDice, streetKickoffState, type SheetView } from "../src/rp/types";

const passer: SheetView = { id: "a", discordId: "a", position: "mc", dice: emptyDice(), fintas: 3, skillId: null, trained: [] };
const marker: SheetView = { ...passer, id: "b", discordId: "b", position: "zag" };
const receiver = { kind: "sheet" as const, sheetId: "c", controllerId: "c" };
const base = () => ({
    ...streetKickoffState("m", "a", "b", ["a"], ["b"], 0),
    deadBall: null,
    sector: 5,
    ballHolder: { kind: "sheet" as const, sheetId: "a", controllerId: "a" },
});
const sample = (n: number, die = 12) => (n - 0.5) / die;
function draws(...values: number[]) {
    return jest.fn(() => {
        const value = values.shift();
        if (value === undefined) throw Error("Rolagem inesperada");
        return value;
    });
}
it.each(["short", "long"] as const)("passe %s em 8×8 rerrola os dois e usa o resultado final, sem duplicar turno", (kind) => {
    const random = draws(sample(8), sample(8), sample(10), sample(6));
    const result = applyPass(base(), passer, kind, receiver, random, marker);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state).toMatchObject({ possession: "human", offensiveThisHalf: 1, ballHolder: receiver });
    expect(result.text).toContain("Empate em 8; nova rolagem: 10 vs 6");
    expect(result.text).toContain("conecta (10)");
    expect(random).toHaveBeenCalledTimes(4);
    expect(result.state.overview!.teams.home).toMatchObject({ actions: 1, passes: 1, completedPasses: 1 });
});
it.each(["short", "long"] as const)("defesa pode vencer o desempate de um passe %s", (kind) => {
    const result = applyPass(base(), passer, kind, receiver, draws(sample(8), sample(8), sample(6), sample(10)), marker);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.possession).toBe("npc");
    expect(result.state.needsControl).toBe(false);
    expect(result.state.overview!.teams.away.recoveries).toBe(1);
    expect(result.text).toContain("nova rolagem: 6 vs 10");
});
it("repete o desempate se os novos dados também empatarem", () => {
    const random = draws(sample(8), sample(8), sample(9), sample(9), sample(10), sample(7));
    const result = applyPass(base(), passer, "short", receiver, random, marker);
    expect(result.ok && result.text).toContain("nova rolagem (2 desempates): 10 vs 7");
    expect(random).toHaveBeenCalledTimes(6);
});
it("mantém o requisito mínimo do passe no resultado final sem criar falta no desempate", () => {
    const result = applyPass(base(), passer, "short", receiver, draws(sample(8), sample(8), sample(2), sample(1)), marker);
    expect(result.ok && result.state).toMatchObject({ deadBall: "throwin", possession: "npc", offensiveThisHalf: 1 });
    expect(result.ok && result.state.lastFoul).toBeUndefined();
});
it("rolagens diferentes não recebem desempate", () => {
    const random = draws(sample(8), sample(7));
    const result = applyPass(base(), passer, "short", receiver, random, marker);
    expect(random).toHaveBeenCalledTimes(2);
    expect(result.ok && result.text).not.toContain("Empate em");
});
it("preserva dados distintos das fichas: passe d17 e desarme d13", () => {
    const a = { ...passer, dice: emptyDice(17) },
        b = { ...marker, dice: emptyDice(13) };
    const random = draws(sample(8, 17), sample(8, 13), sample(16, 17), sample(12, 13));
    const result = applyPass(base(), a, "short", receiver, random, b);
    expect(result.ok && result.text).toContain("nova rolagem: 16 vs 12");
});
it("falta continua tendo prioridade quando o contato não oferece vantagem definida", () => {
    const result = applyPass(base(), passer, "short", receiver, draws(sample(3), sample(3), 0.99), marker);
    expect(result.ok && result.state).toMatchObject({ deadBall: "fk", phase: "dead", possession: "human" });
});
it("cobrança por passe e lançamento GK continuam sem oposição e sem desempate", () => {
    const random = draws(sample(8));
    expect(applyPass({ ...base(), deadBall: "fk" }, passer, "short", receiver, random, marker).ok).toBe(true);
    expect(random).toHaveBeenCalledTimes(1);
    const launch = draws(sample(8));
    expect(
        applySetPiece(
            { ...base(), deadBall: "goalkick", ballHolder: null },
            { ...passer, position: "gk" },
            "gkLaunch",
            launch,
            null,
            receiver,
        ).ok,
    ).toBe(true);
    expect(launch).toHaveBeenCalledTimes(1);
});
it("usa ataque salvo e clique da defesa uma vez, depois sorteia apenas os desempates", async () => {
    const state = withPending(
        base(),
        { side: "away", sheet: marker },
        passer.discordId,
        { kind: "pass", pass: "short", targetId: "c" },
        Date.now(),
        passer,
        { ...passer, id: "c", discordId: "c" },
    );
    state.pendingAction!.attackSample = sample(8);
    const random = jest.spyOn(Math, "random").mockReturnValueOnce(sample(10)).mockReturnValueOnce(sample(6));
    try {
        const result = await withActionRoll(sample(8), 0, async () => resolveStreetPending(state, passer, marker, "desarme", actionRandom));
        expect(result.ok && result.text).toContain("nova rolagem: 10 vs 6");
        expect(random).toHaveBeenCalledTimes(2);
        if (!result.ok) return;
        const text = formatRpAction({ kind: "defense", defense: "desarme", attr: "desarme" }, marker, base(), result.state, result.text, {
            rolled: 8,
        });
        expect(text).toContain("**Rolagem inicial** ﹕ 8");
        expect(text).toContain("10 vs 6");
    } finally {
        random.mockRestore();
    }
});
it("limita empates sucessivos e informa explicitamente a decisão de segurança", () => {
    const random = jest.fn(() => sample(8));
    const result = applyPass(base(), passer, "short", receiver, random, marker);
    expect(result.ok && result.text).toContain("32 desempates");
    expect(result.ok && result.text).toContain("Limite de desempates atingido; vantagem do atacante");
    expect(random).toHaveBeenCalledTimes(66);
});
