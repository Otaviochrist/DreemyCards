import { actionRandom } from "./rollRandom";
import {
    DRIBBLE_STARS,
    DIE_MAX_PLACED_SHOT,
    FITNESS_MISS_OFFICIALS,
    FITNESS_THRESHOLD,
    INJURY_CHANCE,
    INJURY_TABLE,
    MINIMA,
    RP_SKILLS,
    WO_MS,
    type RpAttr,
    type RpSkillId,
} from "../config/rp";
import { pickRandom } from "../functions/random";
import { canUseDribble, dieFor, duelHigher, hitsMin, npcDie, onNaturalPosition, resolveGk, skillBonus, shotMin, totalRoll } from "./dice";
import {
    applyDominar,
    applyHeaderControl,
    completePass,
    failRun,
    finishShot,
    isolatedShot,
    legalHeader,
    legalShot,
    loseDribbleAfterRun,
    succeedRun,
    tickOffensive,
    turnover,
    winDribble,
    woIfStale,
} from "./matchState";
import { LINES, narrate } from "./templates";
import type { ActorRef, MatchState, SheetView } from "./types";
import { actorKey } from "./types";

export type EngineResult = { ok: true; state: MatchState; text: string } | { ok: false; error: string; state: MatchState };

function bonus(sheet: SheetView, attr: RpAttr, sector?: number, placedShot = false): number {
    return skillBonus(sheet.skillId, attr, sector, placedShot);
}

function faces(sheet: SheetView, attr: RpAttr): number {
    return dieFor(sheet.dice, attr, onNaturalPosition(sheet.position, attr));
}

function npcFaces(sheet: SheetView, attr: RpAttr, npcConst: number): number {
    return npcDie(faces(sheet, attr), npcConst);
}

/** Opposing roll: the human defender's sheet when given, otherwise the NPC die. */
function oppose(sheet: SheetView, attr: RpAttr, state: MatchState, opponent: SheetView | null): { faces: number; bonus: number } {
    if (opponent) return { faces: faces(opponent, attr), bonus: bonus(opponent, attr, state.sector) };
    return { faces: npcFaces(sheet, attr, state.npcConst), bonus: 0 };
}

function actorOf(sheet: SheetView): ActorRef {
    return { kind: "sheet", sheetId: sheet.id, controllerId: sheet.discordId };
}

function assertHumanOnBall(state: MatchState, sheet: SheetView): string | null {
    const stale = woIfStale(state, Date.now(), WO_MS);
    if (stale.phase === "ended" && stale.endedReason === "wo") return "wo";
    if (state.phase === "ended") return "A partida já acabou.";
    if (state.possession !== "human") return "A bola está com o adversário. Use defesa quando o bot pedir, ou aguarde a posse.";
    if (state.phase !== "await_dribble" && state.lastActorKey === actorKey(actorOf(sheet)))
        return "Rodízio: quem acabou de agir não joga este lance.";
    if (state.ballHolder && actorKey(state.ballHolder) !== actorKey(actorOf(sheet))) {
        return "A bola está com outro corpo.";
    }
    return null;
}

export function applyPass(
    state: MatchState,
    sheet: SheetView,
    kind: "short" | "long",
    target: ActorRef | null,
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
): EngineResult {
    if (kind === "long" && state.consecutiveLongPass)
        return { ok: false, error: "Passe longo não pode ser usado duas vezes seguidas.", state };
    if (state.needsControl && !state.aerial) return { ok: false, error: "Domine a bola antes.", state };
    const blocked = assertHumanOnBall(state, sheet);
    if (blocked === "wo")
        return { ok: true, state: woIfStale(state, Date.now(), WO_MS), text: narrate(woIfStale(state, Date.now(), WO_MS), LINES.wo()) };
    if (blocked) return { ok: false, error: blocked, state };
    const pass = totalRoll(faces(sheet, "passe"), bonus(sheet, "passe", state.sector), random);
    const block = oppose(sheet, "desarme", state, opponent);
    const npcBlock = totalRoll(block.faces, block.bonus, random);
    const { state: next, outcome } = completePass(state, actorOf(sheet), kind, pass.total, npcBlock.total, target);
    if (outcome === "complete")
        return { ok: true, state: next, text: narrate(next, LINES.passOk(kind === "short" ? "curto" : "longo", pass.total)) };
    if (outcome === "intercept") return { ok: true, state: next, text: narrate(next, LINES.intercept(pass.total, npcBlock.total)) };
    return { ok: true, state: next, text: narrate(next, LINES.passOut(pass.total)) };
}

export function applyRun(
    state: MatchState,
    sheet: SheetView,
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
): EngineResult {
    if (state.needsControl) return { ok: false, error: "Domine a bola antes.", state };
    const blocked = assertHumanOnBall(state, sheet);
    if (blocked === "wo")
        return { ok: true, state: woIfStale(state, Date.now(), WO_MS), text: narrate(woIfStale(state, Date.now(), WO_MS), LINES.wo()) };
    if (blocked) return { ok: false, error: blocked, state };
    const run = totalRoll(faces(sheet, "correr"), bonus(sheet, "correr"), random);
    if (!hitsMin(run.total, MINIMA.correr)) {
        const next = failRun(state, actorOf(sheet));
        return { ok: true, state: next, text: narrate(next, LINES.runFail(run.total)) };
    }
    const next = succeedRun(state, actorOf(sheet));
    const tackle = oppose(sheet, "desarme", state, opponent);
    const duel = duelHigher(faces(sheet, "drible"), tackle.faces, bonus(sheet, "drible"), tackle.bonus, random);
    if (duel.winner === "a") {
        const won = winDribble(next, actorOf(sheet), "pos-correr");
        return { ok: true, state: won, text: narrate(won, `${LINES.runOk(run.total)} ${LINES.dribbleWin(duel.a)}`) };
    }
    const lost = loseDribbleAfterRun(next);
    return { ok: true, state: lost, text: narrate(lost, `${LINES.runOk(run.total)} ${LINES.dribbleLose(duel.a, duel.b)}`) };
}

export function applyControl(state: MatchState, sheet: SheetView, random: () => number = actionRandom): EngineResult {
    if (!state.needsControl || state.aerial) return { ok: false, error: "Não há domínio de chão agora (bola alta = /cabeceio).", state };
    const roll = totalRoll(faces(sheet, "dominio"), bonus(sheet, "dominio"), random);
    const next = applyDominar(state, actorOf(sheet), roll.total);
    const line = hitsMin(roll.total, MINIMA.dominio) ? LINES.controlOk(roll.total) : LINES.controlFail(roll.total);
    return { ok: true, state: next, text: narrate(next, line) };
}

export function applyDribble(
    state: MatchState,
    sheet: SheetView,
    kind: keyof typeof DRIBBLE_STARS,
    random: () => number = actionRandom,
): EngineResult {
    if (state.needsControl) return { ok: false, error: "Domine a bola antes.", state };
    const blocked = assertHumanOnBall(state, sheet);
    if (blocked) return { ok: false, error: blocked === "wo" ? LINES.wo() : blocked, state };
    if (!canUseDribble(kind, sheet.fintas)) return { ok: false, error: `Precisa de ${DRIBBLE_STARS[kind]}★ para este drible.`, state };
    if (kind === "confundir" && state.lastDribble === "confundir")
        return { ok: false, error: "Confundir não pode duas vezes seguidas.", state };
    if (kind === "avancar" && state.avancarStreak >= 2) return { ok: false, error: "Avançar no máximo 2 vezes seguidas.", state };
    const min =
        MINIMA[
            kind === "chapeu"
                ? "chapeu"
                : kind === "avancar"
                  ? "avancar"
                  : kind === "pedalada"
                    ? "pedalada"
                    : kind === "confundir"
                      ? "confundir"
                      : "caneta"
        ];
    const roll = totalRoll(faces(sheet, "drible"), bonus(sheet, "drible"), random);
    if (!hitsMin(roll.total, min)) {
        const next = turnover(tickOffensive(state));
        return { ok: true, state: next, text: narrate(next, `Drible falhou (${roll.total}).`) };
    }
    const next = winDribble(tickOffensive(state), actorOf(sheet), kind);
    return { ok: true, state: next, text: narrate(next, LINES.dribbleWin(roll.total)) };
}

export function applyShot(
    state: MatchState,
    sheet: SheetView,
    placed: boolean,
    defenderBlocks: boolean,
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
): EngineResult {
    if (state.needsControl) return { ok: false, error: "Domine a bola antes.", state };
    const blocked = assertHumanOnBall(state, sheet);
    if (blocked) return { ok: false, error: blocked === "wo" ? LINES.wo() : blocked, state };
    if (!legalShot(state, placed))
        return { ok: false, error: placed ? "Chute colocado só no 5/7." : "Chute normal só no 6/7 ou 7/7.", state };
    const attr: RpAttr = "chute";
    const min = placed ? (state.sector === 5 ? MINIMA.chuteColocado : MINIMA.chuteColocadoLongo) : shotMin(state.sector, false)!;
    const shotFaces = faces(sheet, attr);
    const effectiveFaces = placed ? Math.min(shotFaces, DIE_MAX_PLACED_SHOT) : shotFaces;
    const shot = totalRoll(effectiveFaces, bonus(sheet, attr, state.sector, placed), random);
    if (!hitsMin(shot.total, min)) {
        const next = isolatedShot(state, defenderBlocks);
        return { ok: true, state: next, text: narrate(next, LINES.isolated()) };
    }
    const keeper = oppose(sheet, "defesaGk", state, opponent);
    const gk = totalRoll(keeper.faces, keeper.bonus, random);
    const next = finishShot(state, shot.total, gk.total);
    const kind = resolveGk(shot.total, gk.total);
    const line =
        kind === "goal"
            ? LINES.shotGoal(shot.total, gk.total)
            : kind === "corner"
              ? LINES.shotCorner(shot.total, gk.total)
              : LINES.shotHeld(shot.total, gk.total);
    return { ok: true, state: next, text: narrate(next, line) };
}

export function applyHeader(
    state: MatchState,
    sheet: SheetView,
    kind: "chute" | "dominio" | "passe",
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
    target: ActorRef | null = null,
): EngineResult {
    if (!legalHeader(state)) return { ok: false, error: "Cabeceio só após lançamento do GK ou passe longo (bola alta).", state };
    const blocked = assertHumanOnBall(state, sheet);
    if (blocked) return { ok: false, error: blocked === "wo" ? LINES.wo() : blocked, state };
    const roll = totalRoll(faces(sheet, "cabeceio"), bonus(sheet, "cabeceio"), random);
    if (kind === "dominio") {
        const next = applyHeaderControl(state, actorOf(sheet), roll.total);
        return {
            ok: true,
            state: next,
            text: narrate(next, hitsMin(roll.total, MINIMA.cabeceioDominio) ? LINES.controlOk(roll.total) : LINES.controlFail(roll.total)),
        };
    }
    if (kind === "passe") {
        if (!hitsMin(roll.total, MINIMA.cabeceioPasse)) {
            const next = turnover(tickOffensive(state));
            return { ok: true, state: next, text: narrate(next, LINES.passOut(roll.total)) };
        }
        const { state: next } = completePass(
            { ...state, needsControl: false, aerial: false },
            actorOf(sheet),
            "short",
            roll.total,
            null,
            target,
        );
        return { ok: true, state: next, text: narrate(next, LINES.passOk("de cabeça", roll.total)) };
    }
    if (!hitsMin(roll.total, MINIMA.cabeceioChute) || (state.sector !== 6 && state.sector !== 7 && state.sector !== 5)) {
        const next = isolatedShot(
            state.competition ? { ...state, needsControl: false } : tickOffensive({ ...state, needsControl: false }),
            false,
        );
        return { ok: true, state: next, text: narrate(next, LINES.isolated()) };
    }
    const keeper = oppose(sheet, "defesaGk", state, opponent);
    const gk = totalRoll(keeper.faces, keeper.bonus, random);
    const next = finishShot({ ...state, needsControl: false, aerial: false }, roll.total, gk.total);
    const kindGk = resolveGk(roll.total, gk.total);
    const line =
        kindGk === "goal"
            ? LINES.shotGoal(roll.total, gk.total)
            : kindGk === "corner"
              ? LINES.shotCorner(roll.total, gk.total)
              : LINES.shotHeld(roll.total, gk.total);
    return { ok: true, state: next, text: narrate(next, line) };
}

export function applySetPiece(
    state: MatchState,
    sheet: SheetView,
    kind: "fk" | "pen" | "throwin" | "gkLaunch",
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
    target: ActorRef | null = null,
): EngineResult {
    if (state.competition) {
        if (kind === "throwin" && state.deadBall !== "throwin") return { ok: false, error: "Não há lateral para cobrar agora.", state };
        if (kind === "fk" && state.deadBall !== "fk") return { ok: false, error: "Não há falta para cobrar agora.", state };
        if (kind === "pen" && state.deadBall !== "pen") return { ok: false, error: "Não há pênalti para cobrar agora.", state };
        if (kind === "gkLaunch" && state.deadBall !== "goalkick" && (sheet.position !== "gk" || state.needsControl))
            return { ok: false, error: "Lançamento é do goleiro com a bola ou na reposição de tiro de meta.", state };
    }
    if (kind === "throwin" && state.deadBall !== "throwin" && state.deadBall !== "kickoff") {
        /* lateral also allowed after throwin flag */
    }
    const blocked = assertHumanOnBall(state, sheet);
    if (blocked && kind !== "gkLaunch") {
        if (
            state.deadBall === "throwin" ||
            state.deadBall === "fk" ||
            state.deadBall === "pen" ||
            state.deadBall === "corner" ||
            state.deadBall === "goalkick" ||
            state.deadBall === "kickoff"
        ) {
            /* ok to take restart */
        } else if (blocked) return { ok: false, error: blocked === "wo" ? LINES.wo() : blocked, state };
    }
    if (kind === "gkLaunch") {
        const roll = totalRoll(faces(sheet, "defesaGk"), bonus(sheet, "defesaGk"), random);
        if (!hitsMin(roll.total, MINIMA.gkLaunch))
            return {
                ok: true,
                state: turnover(tickOffensive(state)),
                text: narrate(turnover(tickOffensive(state)), LINES.passOut(roll.total)),
            };
        const { state: next } = completePass(
            { ...state, deadBall: null, phase: "open", ballHolder: actorOf(sheet) },
            actorOf(sheet),
            "long",
            99,
            null,
            target,
        );
        return {
            ok: true,
            state: { ...next, aerial: true, needsControl: true },
            text: narrate({ ...next, aerial: true }, `Lançamento do goleiro (${roll.total}).`),
        };
    }
    if (kind === "pen") {
        if (state.deadBall !== "pen" && state.sector !== 6 && state.sector !== 7)
            return { ok: false, error: "Não há pênalti agora.", state };
        const roll = totalRoll(faces(sheet, "penalti"), bonus(sheet, "penalti"), random);
        const keeper = oppose(sheet, "defesaPenalti", state, opponent);
        const gk = totalRoll(keeper.faces, keeper.bonus, random);
        if (!hitsMin(roll.total, MINIMA.penalti))
            return {
                ok: true,
                state: turnover(tickOffensive(state)),
                text: narrate(turnover(tickOffensive(state)), `Pênalti para fora (${roll.total}).`),
            };
        const next = finishShot({ ...state, deadBall: null, phase: "open" }, roll.total, gk.total);
        return { ok: true, state: next, text: narrate(next, `Pênalti ${roll.total} vs ${gk.total}.`) };
    }
    if (kind === "fk") {
        const min = state.sector >= 6 ? MINIMA.falta67 : MINIMA.falta57;
        const roll = totalRoll(faces(sheet, "cobrancaFalta"), bonus(sheet, "cobrancaFalta"), random);
        if (!hitsMin(roll.total, min))
            return {
                ok: true,
                state: turnover(tickOffensive({ ...state, deadBall: null })),
                text: narrate(turnover(tickOffensive(state)), `Falta para fora (${roll.total}).`),
            };
        const keeper = oppose(sheet, "defesaFalta", state, opponent);
        const gk = totalRoll(keeper.faces, keeper.bonus, random);
        const next = finishShot({ ...state, deadBall: null, phase: "open" }, roll.total, gk.total);
        return { ok: true, state: next, text: narrate(next, `Cobrança ${roll.total} vs ${gk.total}.`) };
    }
    const { state: next } = completePass(
        { ...state, deadBall: null, phase: "open", ballHolder: actorOf(sheet) },
        actorOf(sheet),
        "short",
        99,
        null,
        target,
    );
    return { ok: true, state: next, text: narrate(next, "Lateral cobrado.") };
}

export function applyDefend(
    state: MatchState,
    sheet: SheetView,
    kind: "desarme" | "bloqueio" | "carrinho",
    random: () => number = actionRandom,
): EngineResult {
    if (state.phase === "ended") return { ok: false, error: "A partida já acabou.", state };
    if (state.possession !== "npc") return { ok: false, error: "O adversário não está com a bola.", state };
    const npcAttack = totalRoll(npcDie(12, state.npcConst), 0, random);
    const def = totalRoll(faces(sheet, "desarme"), bonus(sheet, "desarme"), random);
    if (kind === "carrinho" && !hitsMin(def.total, MINIMA.carrinho)) {
        const next = { ...state, deadBall: "fk" as const, phase: "dead" as const, possession: "human" as const, lastActionAt: Date.now() };
        return { ok: true, state: next, text: narrate(next, `Carrinho em falta (${def.total}).`) };
    }
    if (def.total <= 3 && kind === "desarme") {
        const next = { ...state, deadBall: "fk" as const, phase: "dead" as const, possession: "human" as const, lastActionAt: Date.now() };
        return { ok: true, state: next, text: narrate(next, `Falta no desarme (${def.total}).`) };
    }
    if (def.total > npcAttack.total) {
        const next = turnover(state);
        return { ok: true, state: next, text: narrate(next, `Bola recuperada (${def.total} vs ${npcAttack.total}).`) };
    }
    return { ok: true, state, text: narrate(state, `Não chegou (${def.total} vs ${npcAttack.total}).`) };
}

export function rollInjury(random: () => number = Math.random, skillId: RpSkillId | null = null): number {
    if (random() > INJURY_CHANCE) return 0;
    let d20 = Math.floor(random() * 20) + 1;
    if (skillId && RP_SKILLS[skillId].attrs === "lesao") d20 = Math.min(20, d20 + RP_SKILLS[skillId].bonus);
    const band = INJURY_TABLE.find((row) => d20 >= row.min && d20 <= row.max);
    if (!band) return 0;
    if (band.games === "roll13") return pickRandom([1, 1, 1, 2, 2, 3], random) ?? 1;
    return band.games === 0 ? 0 : band.games;
}

export function applyFitness(dice: SheetView["dice"], missedOfficials: number): SheetView["dice"] {
    if (missedOfficials < FITNESS_MISS_OFFICIALS) return dice;
    const next = { ...dice };
    for (const key of Object.keys(next) as RpAttr[]) {
        if (next[key] > FITNESS_THRESHOLD) next[key] -= 1;
    }
    return next;
}
