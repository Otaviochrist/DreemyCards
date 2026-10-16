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
    streetText,
    toSideView,
    withPending,
} from "./streetEngine";
import type { SheetView, StreetAction, StreetMatchState } from "./types";

export const BOT_ACTION_MS = 15_000;
export function botAction(state: StreetMatchState): StreetAction {
    if (state.deadBall === "kickoff") return { kind: "pass", pass: "short" };
    if (state.deadBall) return { kind: "setPiece", piece: state.deadBall === "goalkick" ? "gkLaunch" : state.deadBall };
    if (state.phase === "await_dribble") return { kind: "dribble", dribble: "avancar" };
    if (state.needsControl) return { kind: "control" };
    return state.sector >= 6 ? { kind: "shot", placed: false } : { kind: "pass", pass: "short" };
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
    const target = passingAction(action) ? (activeBots(state, side).find((s) => s.id !== sheet.id) ?? sheet) : null;
    if (passingAction(action) && target) action = { ...action, targetId: target.discordId };
    const view = { ...toSideView(state, side), lastActorKey: null };
    const attr = oppositionAttr(action);
    const defender = attr ? streetDefenderFor(state, sheets, attr) : null;
    if (defender) {
        const check = runStreetAction(view, sheet, action, () => 0.5, defender.sheet, false, target, true);
        if (!check.ok) return null;
        const pending = withPending({ ...state, lastBotActionAt: now }, defender, sheet.discordId, action, now);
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
            const next = withPending(state, keeper, sheet.discordId, { kind: "headerSave", shotTotal: result.headerShot }, now);
            return {
                state: { ...next, lastBotActionAt: now },
                text: streetText(next, `Cabeceio ${result.headerShot}; aguarda <@${keeper.sheet.discordId}>.`),
            };
        }
        result = applyHeaderSave(view, sheet, result.headerShot, random, botDefender(state, otherSide(side), "defesaGk"));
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
