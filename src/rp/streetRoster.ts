import type { RpAttr, RpPosition } from "../config/rp";
import { STREET_SIDE_MAX } from "./streetMatch";
import { isSentOff } from "./discipline";
import { emptyDice, type SheetView, type StreetMatchState, type StreetSide } from "./types";

export function activeHumans(state: StreetMatchState, side: StreetSide): string[] {
    return (side === "home" ? state.homePlayers : state.awayPlayers).filter((id) => !isSentOff(state, id));
}
/** Existing teams have seven slots. Expulsions never create replacement slots. */
export function withStreetBots(state: StreetMatchState, sheets: SheetView[]): StreetMatchState {
    if (state.npcRosters) return state;
    const rosters = { home: [] as SheetView[], away: [] as SheetView[] };
    for (const side of ["home", "away"] as const) {
        const humans = side === "home" ? state.homePlayers : state.awayPlayers;
        const positions: RpPosition[] = ["gk", "zag", "zag", "mc", "mc", "p", "ca"];
        for (const id of humans) {
            const position = sheets.find((s) => s.discordId === id)?.position;
            const index = position ? positions.indexOf(position) : -1;
            if (index >= 0) positions.splice(index, 1);
            else positions.pop();
        }
        const strength = state.competition?.npcConst[side] ?? state.npcConst;
        rosters[side] = Array.from({ length: Math.max(0, STREET_SIDE_MAX - humans.length) }, (_, index) => ({
            id: `npc:${side}:${index}`,
            discordId: `npc:${side}:${index}`,
            position: positions[index] ?? "ca",
            dice: emptyDice(12 + strength),
            fintas: 3,
            skillId: null,
            trained: [],
        }));
    }
    return { ...state, npcRosters: rosters };
}
export function activeBots(state: StreetMatchState, side: StreetSide): SheetView[] {
    return (state.npcRosters?.[side] ?? []).filter((sheet) => !isSentOff(state, sheet.discordId));
}
export function botById(state: StreetMatchState, id: string): SheetView | null {
    return [...(state.npcRosters?.home ?? []), ...(state.npcRosters?.away ?? [])].find((sheet) => sheet.discordId === id) ?? null;
}
export function botDefender(state: StreetMatchState, side: StreetSide, attr: RpAttr | null): SheetView | null {
    const bots = activeBots(state, side);
    const goalkeeping = attr === "defesaGk" || attr === "defesaFalta" || attr === "defesaPenalti";
    return (goalkeeping ? bots.find((s) => s.position === "gk") : bots.find((s) => s.position !== "gk")) ?? bots[0] ?? null;
}
export function botActor(state: StreetMatchState, side: StreetSide, goalkeeper = false): SheetView | null {
    const bots = activeBots(state, side);
    if (goalkeeper) {
        const keeper = bots.find((s) => s.position === "gk");
        // Without a goalkeeper left (sent off), a field bot takes the goal kick so the match cannot stall.
        return keeper ?? (bots[0] ? { ...bots[0], position: "gk" } : null);
    }
    const holderId = state.ballHolder?.kind === "sheet" ? state.ballHolder.sheetId : null;
    const holder = bots.find((s) => s.id === holderId);
    const available = bots.filter((s) => `s:${s.id}` !== state.lastActorKey);
    const choices = available.length ? available : bots;
    return holder ?? choices.find((s) => s.position !== "gk") ?? choices[0] ?? null;
}

/** Attributes are fixed when the team enters the match, independently of later training. */
export function characterSheet(state: StreetMatchState, id: string): SheetView | null {
    return botById(state, id) ?? state.competition?.sheets[id] ?? state.playerSheets?.[id] ?? null;
}
