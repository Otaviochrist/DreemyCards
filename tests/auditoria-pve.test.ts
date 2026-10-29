import { advanceBotAction } from "../src/rp/streetBots";
import { withStreetBots } from "../src/rp/streetRoster";
import { newNarration } from "../src/rp/narration";
import { emptyDice, streetKickoffState, type SheetView } from "../src/rp/types";

const sheets: SheetView[] = (["gk", "zag", "zag", "mc", "mc", "p", "ca"] as const).map((position, i) => ({
    id: `h${i}`,
    discordId: `h${i}`,
    position,
    dice: emptyDice(),
    fintas: 3,
    skillId: null,
    trained: [],
}));
it.each([1, 2, 3, 4])("PvE com sete humanos cobra falta por passe no setor %s sem exigir NPC defensor", (sector) => {
    const ids = sheets.map((s) => s.id);
    const initial = withStreetBots(streetKickoffState("m", "h0", "npc:away", ids, [], 0), sheets);
    initial.narration = newNarration(ids, []);
    Object.assign(initial, { sector, deadBall: "fk", possession: "npc", phase: "dead" });
    const state = JSON.parse(JSON.stringify(initial)); // Includes recovery after process restart.
    const random = jest.fn(() => 0.8);
    const result = advanceBotAction(state, sheets, random, Date.now() + 20000);
    expect(result).not.toBeNull();
    expect(random).toHaveBeenCalledTimes(1);
    expect(result!.state).toMatchObject({ deadBall: null, possession: "npc", needsControl: true });
    expect(result!.state.pendingAction).toBeNull();
});
it("a cobrança por passe que falha entrega a bola sem inventar defesa humana", () => {
    const ids = sheets.map((s) => s.id),
        state = withStreetBots(streetKickoffState("m", "h0", "npc:away", ids, [], 0), sheets);
    state.narration = newNarration(ids, []);
    Object.assign(state, { sector: 4, deadBall: "fk", possession: "npc", phase: "dead" });
    const random = jest.fn(() => 0),
        result = advanceBotAction(state, sheets, random, Date.now() + 20000);
    expect(random).toHaveBeenCalledTimes(1);
    expect(result!.state).toMatchObject({ possession: "human", deadBall: "throwin", pendingAction: null });
});
