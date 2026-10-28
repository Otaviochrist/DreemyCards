import { pendingDefenseLabel } from "../src/rp/defenseUi";
import { streetKickoffState } from "../src/rp/types";
it("identifies the NPC separately from its narrator even if the human was sent off", () => {
    const state = streetKickoffState("m", "a", "b", ["a"], ["b"], 0);
    state.pendingDefenderId = "npc:away:2";
    state.pendingControllerId = "b";
    state.discipline = { b: { yellows: 0, sentOff: true } };
    expect(pendingDefenseLabel(state)).toBe("Bot 3 (Fora) · narrador <@b>");
    state.pendingControllerId = "npc:away:2";
    expect(pendingDefenseLabel(state)).toBe("Bot 3 (Fora) · aguarda narrador");
    state.pendingDefenderId = "b";
    state.pendingControllerId = "b";
    expect(pendingDefenseLabel(state)).toBe("<@b>");
});
