import { MINIMA, type RpAttr, type RpPosition } from "../config/rp";
import { dieFor, hitsMin, onNaturalPosition, skillBonus, totalRoll } from "./dice";
import { applyControl, applyDribble, applyHeader, applyPass, applyRun, applySetPiece, applyShot, type EngineResult } from "./engine";
import type { MatchState, SheetView, StreetAction, StreetMatchState, StreetSide } from "./types";

export const STREET_REACTION_MS = 3 * 60_000;
export const STREET_AUTO_MS = 2 * 60_000;

export type StreetDefenseKind = "desarme" | "bloqueio" | "carrinho";
export type StreetController = { side: StreetSide; sheet: SheetView };
export type StreetResult = { ok: true; state: StreetMatchState; text: string } | { ok: false; error: string };

const GK_ATTRS: readonly RpAttr[] = ["defesaGk", "defesaPenalti", "defesaFalta"];

export function otherSide(side: StreetSide): StreetSide {
    return side === "home" ? "away" : "home";
}

export function sideInPossession(state: MatchState): StreetSide {
    return state.possession === "human" ? "home" : "away";
}

export function streetCanRepeatRotation(state: StreetMatchState, side: StreetSide): boolean {
    const players = side === "home" ? state.homePlayers : state.awayPlayers;
    return sideInPossession(state) === side && players.length <= 1 && state.phase !== "await_dribble";
}

/** The engine always plays as "human"; the away side sees a mirrored possession and score. */
export function toSideView(state: StreetMatchState, side: StreetSide): StreetMatchState {
    if (side === "home") return state;
    return {
        ...state,
        possession: state.possession === "human" ? "npc" : "human",
        humanGoals: state.npcGoals,
        npcGoals: state.humanGoals,
    };
}

export function fromSideView(view: MatchState, side: StreetSide, base: StreetMatchState): StreetMatchState {
    const merged = { ...base, ...view } as StreetMatchState;
    return side === "home" ? merged : toSideView(merged, "away");
}

function positionScore(position: RpPosition, sector: number): number {
    if (sector >= 7) return position === "gk" ? 100 : position === "zag" ? 80 : 0;
    if (sector >= 6) return position === "zag" ? 100 : position === "mc" ? 70 : 0;
    if (sector >= 4) return position === "mc" ? 100 : position === "zag" ? 70 : 0;
    return position === "p" ? 100 : position === "mc" ? 70 : position === "ca" ? 60 : 0;
}

export function oppositionAttr(action: StreetAction): RpAttr | null {
    if (action.kind === "pass" || action.kind === "run") return "desarme";
    if (action.kind === "shot") return "defesaGk";
    if (action.kind === "header") return action.header === "chute" ? "defesaGk" : null;
    if (action.kind === "setPiece") return action.piece === "pen" ? "defesaPenalti" : action.piece === "fk" ? "defesaFalta" : null;
    return null;
}

/** Human of the defending side covering the sector (goalkeeper for saves); null means the NPC defends. */
export function streetDefenderFor(state: StreetMatchState, sheets: SheetView[], attr: RpAttr): StreetController | null {
    const side = otherSide(sideInPossession(state));
    const ids = side === "home" ? state.homePlayers : state.awayPlayers;
    const candidates = sheets.filter((sheet) => ids.includes(sheet.discordId));
    if (GK_ATTRS.includes(attr)) {
        const keeper = candidates.find((sheet) => sheet.position === "gk");
        return keeper ? { side, sheet: keeper } : null;
    }
    const ranked = candidates
        .map((sheet) => ({ sheet, score: positionScore(sheet.position, state.sector) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
    return ranked[0] ? { side, sheet: ranked[0].sheet } : null;
}

export function runStreetAction(
    view: MatchState,
    sheet: SheetView,
    action: StreetAction,
    random: () => number = Math.random,
    opponent: SheetView | null = null,
    blocks = false,
): EngineResult {
    switch (action.kind) {
        case "pass":
            return applyPass(view, sheet, action.pass, null, random, opponent);
        case "run":
            return applyRun(view, sheet, random, opponent);
        case "control":
            return applyControl(view, sheet, random);
        case "dribble":
            return applyDribble(view, sheet, action.dribble, random);
        case "shot":
            return applyShot(view, sheet, action.placed, blocks, random, opponent);
        case "header":
            return applyHeader(view, sheet, action.header, random, opponent);
        case "setPiece":
            return applySetPiece(view, sheet, action.piece, random, opponent);
    }
}

export function withPending(
    state: StreetMatchState,
    defender: StreetController,
    actorId: string,
    action: StreetAction,
    now = Date.now(),
): StreetMatchState {
    return {
        ...state,
        pendingControllerId: defender.sheet.discordId,
        pendingSide: defender.side,
        pendingSince: now,
        pendingAction: { actorId, action },
        rolloverOffered: false,
    };
}

export function clearPending(state: StreetMatchState): StreetMatchState {
    return { ...state, pendingControllerId: null, pendingSide: null, pendingSince: null, pendingAction: null, rolloverOffered: false };
}

export function pendingAge(state: StreetMatchState, now = Date.now()): number {
    return state.pendingSince === null ? 0 : now - state.pendingSince;
}

export function streetPendingExpired(state: StreetMatchState, now = Date.now(), timeoutMs = STREET_REACTION_MS): boolean {
    return state.pendingControllerId !== null && state.pendingSince !== null && pendingAge(state, now) >= timeoutMs;
}

/** Resolves the queued attack against the defender's choice; `roller` is whoever rolls for the defending side. */
export function resolveStreetPending(
    state: StreetMatchState,
    attacker: SheetView,
    roller: SheetView,
    kind: StreetDefenseKind,
    random: () => number = Math.random,
    now = Date.now(),
): StreetResult {
    const pending = state.pendingAction;
    if (!pending || state.pendingSide === null) return { ok: false, error: "Não há lance aguardando defesa." };
    const attackingSide = otherSide(state.pendingSide);
    const cleared = clearPending(state);
    const view = toSideView(cleared, attackingSide);
    if (kind === "carrinho") {
        const tackle = totalRoll(
            dieFor(roller.dice, "desarme", onNaturalPosition(roller.position, "desarme")),
            skillBonus(roller.skillId, "desarme", state.sector),
            random,
        );
        if (!hitsMin(tackle.total, MINIMA.carrinho)) {
            const foul: MatchState = { ...view, deadBall: "fk", phase: "dead", possession: "human", ballHolder: null, lastActionAt: now };
            const next = fromSideView(foul, attackingSide, cleared);
            return {
                ok: true,
                state: next,
                text: streetText(next, `Carrinho de <@${roller.discordId}> em falta (${tackle.total}). Falta para o ataque.`),
            };
        }
    }
    const result = runStreetAction(view, attacker, pending.action, random, roller, kind === "bloqueio");
    if (!result.ok) return { ok: false, error: result.error };
    const next = fromSideView(result.state, attackingSide, cleared);
    return { ok: true, state: next, text: streetText(next, engineLine(result.text)) };
}

export function engineLine(text: string): string {
    const index = text.indexOf("\n");
    return index === -1 ? text : text.slice(index + 1);
}

export function streetText(state: StreetMatchState, line: string): string {
    const clock = `T${state.half} ${state.offensiveThisHalf}/21 · setor ${state.sector}/7`;
    const posse = sideInPossession(state) === "home" ? "posse da Casa" : "posse de Fora";
    const extra = state.needsControl ? " · precisa dominar/cabecear" : "";
    const dead = state.deadBall ? ` · bola parada: ${state.deadBall}` : "";
    const end = state.phase === "ended" ? ` · fim (${state.endedReason ?? "—"})` : "";
    return `**Casa ${state.humanGoals}–${state.npcGoals} Fora** · ${clock} · ${posse}${extra}${dead}${end}\n${line}`;
}

export function asStreetState(state: MatchState): StreetMatchState | null {
    return "matchType" in state && state.matchType === "street" ? (state as StreetMatchState) : null;
}
