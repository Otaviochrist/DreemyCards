import { formatRpAction, sampledActionTotal } from "./actionUi";
import { applyHeaderSave } from "./engine";
import { activeHumans, activeBots, botActor, botDefender, withStreetBots } from "./streetRoster";
import {
    engineLine,
    fromSideView,
    oppositionAttr,
    otherSide,
    passingAction,
    runStreetAction,
    sideInPossession,
    streetDefenderFor,
    streetDefenderForAction,
    deferredShotLine,
    keeperSaveAction,
    streetText,
    toSideView,
    withPending,
} from "./streetEngine";
import type { SheetView, StreetAction, StreetMatchState } from "./types";

export const BOT_ACTION_MS = 15_000;
export function botAction(state: StreetMatchState): StreetAction {
    const holder = botActor(state, sideInPossession(state));
    if (
        !state.deadBall &&
        !state.needsControl &&
        holder?.position === "gk" &&
        state.ballHolder?.kind === "sheet" &&
        state.ballHolder.sheetId === holder.id
    )
        return { kind: "setPiece", piece: "gkLaunch" };
    if (state.deadBall === "kickoff" || (state.deadBall === "fk" && state.sector < 5)) return { kind: "pass", pass: "short" };
    if (state.deadBall) return { kind: "setPiece", piece: state.deadBall === "goalkick" ? "gkLaunch" : state.deadBall };
    if (state.phase === "await_dribble") return { kind: "dribble", dribble: state.avancarStreak >= 2 ? "caneta" : "avancar" };
    if (state.needsControl) {
        if ((state.aerial || state.hybridReception) && state.sector >= 5 && state.offensiveThisHalf % 2 === 0)
            return { kind: "header", header: state.sector >= 6 ? "chute" : "passe" };
        return { kind: "control" };
    }
    if (state.sector >= 6) return { kind: "shot", placed: false };
    const decision = state.offensiveThisHalf % 4;
    if (state.sector === 5 && decision === 2) return { kind: "shot", placed: true };
    if (decision === 1) return { kind: "run" };
    if (decision === 2 && !state.consecutiveLongPass && state.sector < 5) return { kind: "pass", pass: "long" };
    return { kind: "pass", pass: "short" };
}
/** One persisted step, only when no eligible human remains on the attacking side. */
export function advanceBotAction(
    input: StreetMatchState,
    sheets: SheetView[],
    random: () => number = Math.random,
    now = Date.now(),
): { state: StreetMatchState; text: string } | null {
    if (input.phase === "ended" || input.phase === "penalties" || input.pendingAction) return null;
    const side = sideInPossession(input);
    if (input.narration?.modes[side] === "manual" || activeHumans(input, side).length || now - (input.lastBotActionAt ?? 0) < BOT_ACTION_MS)
        return null;
    const state = withStreetBots(input, sheets);
    const sheet = botActor(state, side, state.deadBall === "goalkick");
    // No fabricated replacement if every original slot has been sent off.
    if (!sheet) return null;
    let action = botAction(state);
    if (state.phase !== "await_dribble" && state.lastActorKey === `s:${sheet.id}` && !state.needsControl && !state.deadBall)
        action = { kind: "pass", pass: "short" };
    const targetPositions = state.sector >= 4 ? ["ca", "p", "mc", "zag", "gk"] : ["mc", "zag", "p", "ca", "gk"];
    const receivers = activeBots(state, side)
        .filter((s) => s.id !== sheet.id)
        .sort((a, b) => targetPositions.indexOf(a.position) - targetPositions.indexOf(b.position));
    const target = passingAction(action) ? (receivers[0] ?? sheet) : null;
    if (passingAction(action) && target) action = { ...action, targetId: target.discordId };
    const rawView = toSideView(state, side);
    const view = passingAction(action) && target && target.id !== sheet.id ? { ...rawView, lastActorKey: null } : rawView;
    const attr = oppositionAttr(action, state);
    const defender = streetDefenderForAction(state, sheets, action);
    if (defender) {
        const check = runStreetAction(view, sheet, action, () => 0.5, defender.sheet, false, target, true);
        if (!check.ok) return null;
        const pending = withPending({ ...state, lastBotActionAt: now }, defender, sheet.discordId, action, now, sheet, target);
        pending.pendingAction!.attackSample = random();
        return {
            state: pending,
            text: formatRpAction(action, sheet, view, view, "", {
                rolled: sampledActionTotal(action, sheet, view, pending.pendingAction!.attackSample) ?? undefined,
                pendingId: defender.sheet.discordId,
                scoreboard: streetText(pending, "").trim(),
            }),
        };
    }
    const opponent = botDefender(state, otherSide(side), attr);
    if (attr && !opponent) return null;
    let result = runStreetAction(view, sheet, action, random, opponent, false, target, true);
    if (result.ok && result.headerShot !== undefined) {
        const keeper = streetDefenderFor(state, sheets, "defesaGk");
        if (keeper) {
            const next = withPending(
                fromSideView(result.state, side, state),
                keeper,
                sheet.discordId,
                keeperSaveAction(result),
                now,
                sheet,
            );
            return {
                state: { ...next, lastBotActionAt: now },
                text: streetText(next, `${deferredShotLine(result)}; aguarda <@${keeper.sheet.discordId}>.`),
            };
        }
        result = applyHeaderSave(result.state, sheet, result.headerShot, random, botDefender(state, otherSide(side), "defesaGk"));
    }
    if (!result.ok) return null;
    const next = { ...fromSideView(result.state, side, state), lastBotActionAt: now };
    return {
        state: next,
        text: formatRpAction(action, sheet, view, toSideView(next, side), engineLine(result.text), {
            scoreboard: streetText(next, "").trim(),
        }),
    };
}
