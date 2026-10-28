import { characterLabel } from "./narration";
import type { StreetMatchState } from "./types";

/** Distinguish the defending character from the Discord user controlling it. */
export function pendingDefenseLabel(state: StreetMatchState): string {
    const defender = state.pendingDefenderId ?? state.pendingControllerId;
    if (!defender) return "nenhum personagem";
    if (!defender.startsWith("npc:")) return characterLabel(defender);
    const narrator = state.pendingControllerId;
    return `${characterLabel(defender)} · ${narrator && !narrator.startsWith("npc:") ? `narrador <@${narrator}>` : "aguarda narrador"}`;
}
