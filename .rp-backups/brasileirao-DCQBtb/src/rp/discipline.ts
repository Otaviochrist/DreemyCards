import type { MatchState } from "./types";

export type ContactKind = "desarme" | "carrinho" | "cabeceio";
export type Card = "none" | "yellow" | "red";
type Chances = { red: number; yellow: number };
/** Percentages approved for each natural result of the expanded defensive die. */
export const FOUL_CHANCES: Record<ContactKind, Record<number, Chances>> = {
    desarme: { 1: { red: 30, yellow: 70 }, 2: { red: 5, yellow: 50 }, 3: { red: 0, yellow: 25 } },
    cabeceio: { 1: { red: 0, yellow: 100 }, 2: { red: 0, yellow: 0 }, 3: { red: 0, yellow: 0 } },
    carrinho: {
        1: { red: 70, yellow: 30 },
        2: { red: 30, yellow: 60 },
        3: { red: 10, yellow: 65 },
        4: { red: 0, yellow: 50 },
        5: { red: 0, yellow: 25 },
        6: { red: 0, yellow: 0 },
    },
};
export function isSentOff(state: MatchState, id: string): boolean {
    return state.discipline?.[id]?.sentOff ?? false;
}
export function cardForRoll(kind: ContactKind, roll: number, random: () => number = Math.random): Card | null {
    const chances = FOUL_CHANCES[kind][roll];
    if (!chances) return null;
    if (chances.yellow === 100) return "yellow";
    if (chances.red === 0 && chances.yellow === 0) return "none";
    const percent = random() * 100;
    return percent < chances.red ? "red" : percent < chances.red + chances.yellow ? "yellow" : "none";
}
export function recordFoul(state: MatchState, offenderId: string, kind: ContactKind, roll: number, card: Card): MatchState {
    const old = state.discipline?.[offenderId] ?? { yellows: 0, sentOff: false };
    const yellows = old.yellows + (card === "yellow" ? 1 : 0);
    const secondYellow = card === "yellow" && yellows >= 2;
    const sentOff = old.sentOff || card === "red" || secondYellow;
    return {
        ...state,
        discipline: { ...state.discipline, [offenderId]: { yellows, sentOff } },
        lastFoul: { offenderId, roll, kind, card: secondYellow ? "red" : card, secondYellow },
    };
}
export function playerLabel(id: string): string {
    const npc = /^npc:(home|away):(\d+)$/.exec(id);
    return npc ? `NPC ${npc[1] === "home" ? "Casa" : "Fora"} ${Number(npc[2]) + 1}` : id.startsWith("npc:") ? "NPC adversário" : `<@${id}>`;
}
export function disciplineText(state: MatchState): string {
    const entries = Object.entries(state.discipline ?? {}).filter(([, status]) => status.sentOff || status.yellows > 0);
    return entries.length
        ? entries.map(([id, status]) => `${playerLabel(id)}: ${status.sentOff ? "🟥 expulso" : "🟨 amarelo"}`).join(" · ")
        : "nenhum";
}
export function foulText(state: MatchState): string {
    const foul = state.lastFoul!;
    const name = playerLabel(foul.offenderId);
    const card = foul.secondYellow
        ? "🟨 Segundo amarelo → 🟥 expulsão."
        : foul.card === "red"
          ? "🟥 Vermelho direto, expulso."
          : foul.card === "yellow"
            ? "🟨 Cartão amarelo."
            : "Sem cartão.";
    return `Falta de ${name} no ${foul.kind} (roll ${foul.roll}). ${card} ${state.deadBall === "pen" ? "Pênalti" : "Falta"} para o ataque.`;
}
/** Keep a restart and all mandatory responses alive even when a tackle burns the last turn. */
export function foulRestart(
    state: MatchState,
    offenderId: string,
    kind: ContactKind,
    roll: number,
    card: Card,
    offensiveTick: boolean,
): MatchState {
    const counted = state.offensiveThisHalf + (offensiveTick ? 1 : 0) + (kind === "carrinho" ? 1 : 0);
    const next = recordFoul(state, offenderId, kind, roll, card);
    return {
        ...next,
        offensiveThisHalf: counted,
        deadBall: state.sector >= 6 ? "pen" : "fk",
        phase: "dead",
        ballHolder: null,
        lastActorKey: null,
        needsControl: false,
        aerial: false,
        hybridReception: false,
        runStartSector: undefined,
        keeperAngle: undefined,
        lastActionAt: Date.now(),
    };
}
