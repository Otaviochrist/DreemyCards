import { controllerFor } from "./narration";
import { currentActionSample } from "./rollRandom";
import { type RpAttr, type RpPosition } from "../config/rp";
import { isSentOff } from "./discipline";
import { lastActivityAt } from "./matchState";
import { activeHumans, activeBots, botDefender, characterSheet } from "./streetRoster";
import {
    applyHeaderSave,
    applyKeeperAngle,
    applyControl,
    applyDribble,
    applyHeader,
    applyPass,
    applyRun,
    applySetPiece,
    applyShot,
    type EngineResult,
} from "./engine";
import type { MatchState, SheetView, StreetAction, StreetMatchState, StreetSide } from "./types";

export const STREET_REACTION_MS = 3 * 60_000;
export const STREET_AUTO_MS = 2 * 60_000;

export type StreetDefenseKind = "desarme" | "carrinho" | "ignorar";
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
    const players = [...activeHumans(state, side), ...(state.narration ? activeBots(state, side).map((s) => s.discordId) : [])];
    return sideInPossession(state) === side && players.length <= 1 && state.phase !== "await_dribble";
}

/** The engine always plays as "human"; the away side sees a mirrored possession and score. */
export function toSideView(state: StreetMatchState, side: StreetSide): StreetMatchState {
    if (side === "home")
        return state.competition
            ? { ...state, overviewSide: "home", npcConst: state.competition.npcConst.away, gkOut: state.competition.gkOutSide === "away" }
            : { ...state, overviewSide: "home" };
    return {
        ...state,
        overviewSide: "away",
        possession: state.possession === "human" ? "npc" : "human",
        keeperAngle: state.keeperAngle ? { ...state.keeperAngle, side: state.keeperAngle.side === "human" ? "npc" : "human" } : undefined,
        humanGoals: state.npcGoals,
        npcGoals: state.humanGoals,
        npcConst: state.competition?.npcConst.home ?? state.npcConst,
        gkOut: state.competition ? state.competition.gkOutSide === "home" : state.gkOut,
    };
}

export function fromSideView(view: MatchState, side: StreetSide, base: StreetMatchState): StreetMatchState {
    const merged = { ...base, ...view, advantageFoul: view.advantageFoul } as StreetMatchState;
    const result = side === "home" ? merged : toSideView(merged, "away");
    if (view.half !== base.half)
        Object.assign(result, {
            offensiveThisHalf: 0,
            sector: 4,
            possession: "npc",
            phase: "open",
            deadBall: "kickoff",
            ballHolder: null,
            lastActorKey: null,
            needsControl: false,
            aerial: false,
            gkOut: false,
            consecutiveLongPass: false,
            avancarStreak: 0,
            lastDribble: null,
            pendingControllerId: null,
            pendingSide: null,
            pendingSince: null,
            pendingAction: null,
        });
    const meta = base.competition ? { ...base.competition } : null;
    if (meta && (view.half !== base.half || (meta.gkOutSide === otherSide(side) && !view.gkOut))) delete meta.gkOutSide;
    return {
        ...result,
        overviewSide: undefined,
        ...(base.clubFixture && result.phase === "ended" && result.overview ? { overview: { ...result.overview, ready: false } } : {}),
        npcConst: base.npcConst,
        ...(meta ? { competition: meta, gkOut: meta.gkOutSide === "away" } : {}),
    };
}

function positionScore(position: RpPosition, sector: number): number {
    if (sector >= 7) return position === "gk" ? 100 : position === "zag" ? 80 : 0;
    if (sector >= 6) return position === "zag" ? 100 : position === "mc" ? 70 : 0;
    if (sector >= 4) return position === "mc" ? 100 : position === "zag" ? 70 : 0;
    return position === "p" ? 100 : position === "mc" ? 70 : position === "ca" ? 60 : 0;
}

export function oppositionAttr(action: StreetAction, state?: MatchState): RpAttr | null {
    if (state?.deadBall === "fk" && action.kind === "pass") return null;
    if (action.kind === "pass" || action.kind === "dribble" || action.kind === "shot") return "desarme";
    if (action.kind === "headerSave") return "defesaGk";
    if (action.kind === "header") return "cabeceio";
    if (action.kind === "setPiece") return action.piece === "pen" ? "defesaPenalti" : action.piece === "fk" ? "defesaFalta" : null;
    return null;
}

/** Human of the defending side covering the sector (goalkeeper for saves); null means the NPC defends. */
export function streetDefenderFor(
    state: StreetMatchState,
    sheets: SheetView[],
    attr: RpAttr,
    excludeKeeper = false,
): StreetController | null {
    const side = otherSide(sideInPossession(state));
    const ids = activeHumans(state, side);
    const candidates = [
        ...sheets.filter((sheet) => ids.includes(sheet.discordId)),
        ...(state.narration?.modes[side] === "manual" ? activeBots(state, side) : []),
    ].filter((sheet) => !excludeKeeper || sheet.position !== "gk");
    if (!state.competition && state.homePlayers.length === 1 && state.awayPlayers.length === 1 && candidates[0])
        return { side, sheet: candidates[0] };
    const noBots = state.npcRosters
        ? !state.npcRosters[side].some((s) => !isSentOff(state, s.discordId))
        : (side === "home" ? state.homePlayers : state.awayPlayers).length === 7;
    if (GK_ATTRS.includes(attr)) {
        const keeper = candidates.find((sheet) => sheet.position === "gk");
        return keeper ? { side, sheet: keeper } : noBots && candidates[0] ? { side, sheet: candidates[0] } : null;
    }
    const ranked = candidates
        .map((sheet) => ({ sheet, score: positionScore(sheet.position, state.sector) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
    return ranked[0] ? { side, sheet: ranked[0].sheet } : noBots && candidates[0] ? { side, sheet: candidates[0] } : null;
}

/** Who answers the attack: shots face a line defender first, never the keeper (he saves afterwards). */
export function streetDefenderForAction(state: StreetMatchState, sheets: SheetView[], action: StreetAction): StreetController | null {
    const attr = oppositionAttr(action, state);
    return attr ? streetDefenderFor(state, sheets, attr, action.kind === "shot") : null;
}

export function runStreetAction(
    view: MatchState,
    sheet: SheetView,
    action: StreetAction,
    random: () => number = Math.random,
    opponent: SheetView | null = null,
    blocks = false,
    target: SheetView | null = null,
    deferKeeper = false,
    defense: StreetDefenseKind = "desarme",
): EngineResult {
    if ([sheet, opponent, target].some((s) => s && isSentOff(view, s.discordId)))
        return { ok: false, state: view, error: "Jogador expulso não pode participar do lance." };
    const receiver = target ? { kind: "sheet" as const, sheetId: target.id, controllerId: target.discordId } : null;
    switch (action.kind) {
        case "gkOut":
            return applyKeeperAngle(view, sheet, random);
        case "headerSave":
            return applyHeaderSave(view, sheet, action.shotTotal, random, opponent);
        case "pass":
            return applyPass(
                view,
                sheet,
                action.pass,
                target ? { kind: "sheet", sheetId: target.id, controllerId: target.discordId } : null,
                random,
                opponent,
                defense === "carrinho" ? "carrinho" : "desarme",
            );
        case "run":
            return applyRun(view, sheet, random, opponent);
        case "control":
            return applyControl(view, sheet, random);
        case "dribble":
            return applyDribble(view, sheet, action.dribble, random, opponent, defense === "carrinho" ? "carrinho" : "desarme");
        case "shot":
            return applyShot(
                view,
                sheet,
                action.placed,
                blocks,
                random,
                null,
                defense === "ignorar" ? null : opponent,
                true,
                defense === "carrinho" ? "carrinho" : "desarme",
            );
        case "header":
            return applyHeader(view, sheet, action.header, random, opponent, receiver, deferKeeper);
        case "setPiece":
            return applySetPiece(view, sheet, action.piece, random, opponent, receiver);
    }
}

export function passingAction(action: StreetAction): action is Extract<StreetAction, { kind: "pass" | "header" | "setPiece" }> {
    return (
        action.kind === "pass" ||
        (action.kind === "header" && action.header === "passe") ||
        (action.kind === "setPiece" && (action.piece === "throwin" || action.piece === "corner" || action.piece === "gkLaunch"))
    );
}

export function withPending(
    state: StreetMatchState,
    defender: StreetController,
    actorId: string,
    action: StreetAction,
    now = Date.now(),
    attacker?: SheetView,
    target?: SheetView | null,
): StreetMatchState {
    return {
        ...state,
        lastActionAt: action.kind === "headerSave" ? state.lastActionAt : Math.max(state.lastActionAt, now),
        pendingControllerId: controllerFor(state, defender.sheet.discordId) ?? defender.sheet.discordId,
        pendingDefenderId: defender.sheet.discordId,
        pendingSide: defender.side,
        pendingSince: now,
        pendingAction: {
            actorId,
            action,
            attacker: structuredClone(attacker ?? characterSheet(state, actorId) ?? undefined),
            target: structuredClone(target ?? (passingAction(action) && action.targetId ? characterSheet(state, action.targetId) : null)),
        },
        rolloverOffered: false,
    };
}

export function clearPending(state: StreetMatchState): StreetMatchState {
    return {
        ...state,
        pendingDefenderId: undefined,
        pendingControllerId: null,
        pendingSide: null,
        pendingSince: null,
        pendingAction: null,
        rolloverOffered: false,
    };
}

export function waitingForBotDelivery(state: StreetMatchState): boolean {
    return (
        state.botDelivery?.status === "pending" &&
        state.botDelivery.pendingSince !== undefined &&
        state.botDelivery.pendingSince === state.pendingSince
    );
}

export function pendingAge(state: StreetMatchState, now = Date.now()): number {
    if (waitingForBotDelivery(state)) return 0;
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
    target: SheetView | null = null,
    keeper: StreetController | null = null,
): StreetResult {
    if (isSentOff(state, roller.discordId) || isSentOff(state, attacker.discordId))
        return { ok: false, error: "Jogador expulso não pode participar do lance." };
    const pending = state.pendingAction;
    if (!pending || state.pendingSide === null) return { ok: false, error: "Não há lance aguardando defesa." };
    attacker = pending.attacker ?? attacker;
    target = pending.target === undefined ? target : pending.target;
    const attackingSide = otherSide(state.pendingSide);
    const cleared = { ...clearPending(state), lastActionAt: lastActivityAt(state) };
    const rawView = toSideView(cleared, attackingSide);
    const view =
        streetCanRepeatRotation(cleared, attackingSide) ||
        (!state.narration && attacker.discordId.startsWith("npc:")) ||
        (passingAction(pending.action) && target && target.discordId !== attacker.discordId)
            ? { ...rawView, lastActorKey: null }
            : rawView;
    if (kind === "ignorar" && pending.action.kind !== "shot")
        return { ok: false, error: "Ignorar está disponível apenas na primeira resposta a um chute." };
    if (kind === "carrinho" && oppositionAttr(pending.action) !== "desarme")
        return { ok: false, error: "Este lance exige a resposta do atributo indicado, sem carrinho." };
    const attackerSample = pending.attackSample ?? (currentActionSample() === undefined ? undefined : Math.random());
    let usedAttack = false;

    const duelRandom = () => {
        if (pending.action.kind === "headerSave") return random();
        if (!usedAttack) {
            usedAttack = true;
            return attackerSample ?? random();
        }
        return random();
    };
    let result = runStreetAction(view, attacker, pending.action, duelRandom, roller, false, target, pending.action.kind === "header", kind);
    if (result.ok && result.headerShot !== undefined) {
        if (keeper) {
            const next = withPending(
                fromSideView(result.state, attackingSide, cleared),
                keeper,
                attacker.discordId,
                keeperSaveAction(result),
                Math.max(now, (state.pendingSince ?? 0) + 1),
                attacker,
            );
            next.pendingAction!.messageId = pending.messageId;
            next.pendingAction!.channelId = pending.channelId;
            return {
                ok: true,
                state: next,
                text: streetText(next, `${deferredShotLine(result)}; aguarda defesa de <@${keeper.sheet.discordId}>.`),
            };
        }
        result = applyHeaderSave(result.state, attacker, result.headerShot, random, botDefender(state, state.pendingSide, "defesaGk"));
    }
    if (!result.ok) return { ok: false, error: result.error };
    const next = fromSideView(result.state, attackingSide, cleared);
    return { ok: true, state: next, text: streetText(next, engineLine(result.text)) };
}

/** Pending keeper save for a finish that already beat its first duel (aerial or tackle). */
export function keeperSaveAction(result: { headerShot?: number; deferredFrom?: "shot" }): StreetAction {
    return { kind: "headerSave", shotTotal: result.headerShot!, ...(result.deferredFrom ? { source: result.deferredFrom } : {}) };
}

export function deferredShotLine(result: { headerShot?: number; deferredFrom?: "shot"; text?: string }): string {
    if (result.deferredFrom !== "shot") return `Disputa aérea vencida. Cabeceio ${result.headerShot}`;
    const line = result.text
        ? engineLine(result.text)
              .replace(/\s*Aguarda defesa do goleiro\.$/, "")
              .replace(/\.\s*$/, "")
        : "";
    return line || `Chute ${result.headerShot} passou pela marcação`;
}

export function engineLine(text: string): string {
    const index = text.indexOf("\n");
    return index === -1 ? text : text.slice(index + 1);
}

export function streetText(state: StreetMatchState, line: string): string {
    const clock = `${state.half > 2 ? "PR" : "T"}${state.half > 2 ? state.half - 2 : state.half} ${state.offensiveThisHalf}/${state.actionsPerHalf ?? 21} · setor ${state.sector}/7`;
    const posse = sideInPossession(state) === "home" ? "posse da Casa" : "posse de Fora";
    const extra = state.needsControl ? " · precisa dominar/cabecear" : "";
    const dead = state.deadBall ? ` · bola parada: ${state.deadBall}` : "";
    const last = state.lastAttack
        ? " · ÚLTIMO LANCE — ataque em conclusão"
        : state.offensiveThisHalf === (state.actionsPerHalf ?? 21) - 1
          ? " · próximo lance é o último"
          : "";
    const end = state.phase === "ended" ? ` · fim (${state.endedReason ?? "—"})` : "";
    return `**${state.competition?.homeName ?? "Casa"} ${state.humanGoals}–${state.npcGoals} ${state.competition?.awayName ?? "Fora"}** · ${clock} · ${posse}${extra}${dead}${last}${end}\n${line}`;
}

export function asStreetState(state: MatchState): StreetMatchState | null {
    return "matchType" in state && state.matchType === "street" ? (state as StreetMatchState) : null;
}
