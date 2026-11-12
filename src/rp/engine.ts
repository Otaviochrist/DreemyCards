import { recordAction, recordLegacyDefense, type Resolution } from "./matchOverview";
import { cardForRoll, foulRestart, foulText, isSentOff, recordFoul, type ContactKind } from "./discipline";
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
import { breakTie, canUseDribble, dieFor, hitsMin, npcDie, onNaturalPosition, resolveGk, skillBonus, shotMin, totalRoll } from "./dice";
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
    settlePeriod,
    turnover,
    winDribble,
    woIfStale,
} from "./matchState";
import { LINES, narrate } from "./templates";
import type { ActorRef, MatchState, SheetView } from "./types";
import { actorKey } from "./types";

export type EngineResult =
    | { ok: true; state: MatchState; text: string; headerShot?: number; deferredFrom?: "shot"; resolution?: Resolution }
    | { ok: false; error: string; state: MatchState };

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

function contact(
    state: MatchState,
    id: string,
    kind: ContactKind,
    roll: number,
    tick: boolean,
    random: () => number,
    advantage = false,
): EngineResult | null {
    const card = cardForRoll(kind, roll, random);
    if (card === null) return null;
    if (advantage)
        return { ok: true, state: { ...state, advantageFoul: { offenderId: id, kind, roll, card } }, text: "Vantagem: segue o lance." };
    const next = foulRestart(state, id, kind, roll, card, tick);
    return { ok: true, state: next, text: narrate(next, foulText(next)) };
}
function tackleClock(state: MatchState, kind: ContactKind): MatchState {
    return kind === "carrinho" ? tickOffensive(state) : state;
}

function actorOf(sheet: SheetView): ActorRef {
    return { kind: "sheet", sheetId: sheet.id, controllerId: sheet.discordId };
}

function assertHumanOnBall(state: MatchState, sheet: SheetView): string | null {
    if (isSentOff(state, sheet.discordId)) return "Você foi expulso e não pode atuar nesta partida.";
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

function performPass(
    state: MatchState,
    sheet: SheetView,
    kind: "short" | "long",
    target: ActorRef | null,
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
    defense: "desarme" | "carrinho" = "desarme",
): EngineResult {
    if (kind === "long" && state.consecutiveLongPass)
        return { ok: false, error: "Passe longo não pode ser usado duas vezes seguidas.", state };
    if (state.needsControl) return { ok: false, error: "Domine a bola antes.", state };
    const freeKick = state.deadBall === "fk";
    const blocked = assertHumanOnBall(freeKick ? { ...state, lastActorKey: null, ballHolder: null } : state, sheet);
    if (blocked === "wo")
        return { ok: true, state: woIfStale(state, Date.now(), WO_MS), text: narrate(woIfStale(state, Date.now(), WO_MS), LINES.wo()) };
    if (blocked) return { ok: false, error: blocked, state };
    if (freeKick) state = { ...state, deadBall: null, phase: "open" };
    const pass = totalRoll(faces(sheet, "passe"), bonus(sheet, "passe", state.sector), random);
    const block = oppose(sheet, "desarme", state, opponent);
    const npcBlock = freeKick ? null : totalRoll(block.faces, block.bonus, random);
    const foul = npcBlock
        ? contact(
              state,
              opponent?.discordId ?? "npc:opponent:0",
              defense,
              npcBlock.total,
              true,
              random,
              pass.total >= (kind === "short" ? MINIMA.passeCurto : MINIMA.passeLongo) && pass.total > npcBlock.total,
          )
        : null;
    if (foul && !foul.state.advantageFoul) return foul;
    if (foul) state = foul.state;
    const duel = npcBlock
        ? breakTie(pass.total, npcBlock.total, () => ({
              attack: totalRoll(faces(sheet, "passe"), bonus(sheet, "passe", state.sector), random).total,
              defense: totalRoll(block.faces, block.bonus, random).total,
          }))
        : null;
    const passTotal = duel?.attack ?? pass.total;
    const blockTotal = duel?.defense ?? null;
    const tie = duel ? tieLine(pass.total, duel) : "";
    const { state: next, outcome } = completePass(
        freeKick ? state : tackleClock(state, defense),
        actorOf(sheet),
        kind,
        passTotal,
        blockTotal,
        target,
    );
    if (outcome === "complete")
        return {
            ok: true,
            state: next,
            resolution: { completedPass: true },
            text: narrate(next, tie + LINES.passOk(kind === "short" ? "curto" : "longo", passTotal)),
        };
    if (outcome === "intercept")
        return {
            ok: true,
            state: next,
            resolution: { recovered: true },
            text: narrate(next, tie + LINES.intercept(passTotal, blockTotal!)),
        };
    return { ok: true, state: next, text: narrate(next, tie + LINES.passOut(passTotal)) };
}

function performRun(
    state: MatchState,
    sheet: SheetView,
    random: () => number = actionRandom,
    _opponent: SheetView | null = null,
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
    return { ok: true, state: next, text: narrate(next, LINES.runOk(run.total)) };
}

function performControl(state: MatchState, sheet: SheetView, random: () => number = actionRandom): EngineResult {
    if (!state.needsControl) return { ok: false, error: "Não há bola para dominar agora.", state };
    const blocked = assertHumanOnBall(state, sheet);
    if (blocked) return { ok: false, error: blocked, state };
    const roll = totalRoll(faces(sheet, "dominio"), bonus(sheet, "dominio"), random);
    const next = applyDominar(state, actorOf(sheet), roll.total);
    const line = hitsMin(roll.total, MINIMA.dominio) ? LINES.controlOk(roll.total) : LINES.controlFail(roll.total);
    return { ok: true, state: next, text: narrate(next, line) };
}

function performDribble(
    state: MatchState,
    sheet: SheetView,
    kind: keyof typeof DRIBBLE_STARS,
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
    defense: "desarme" | "carrinho" = "desarme",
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
    const defender = oppose(sheet, "desarme", state, opponent);
    const block = totalRoll(defender.faces, defender.bonus, random);
    const foul = contact(
        state,
        opponent?.discordId ?? "npc:opponent:0",
        defense,
        block.total,
        false,
        random,
        roll.total >= min && roll.total > block.total,
    );
    if (foul && !foul.state.advantageFoul) return foul;
    if (foul) state = foul.state;
    state = tackleClock(state, defense);
    if (!hitsMin(roll.total, min)) {
        const next = turnover(state);
        return { ok: true, state: next, text: narrate(next, `Drible falhou (${roll.total}).`) };
    }

    const duel = breakTie(roll.total, block.total, () => ({
        attack: totalRoll(faces(sheet, "drible"), bonus(sheet, "drible"), random).total,
        defense: totalRoll(defender.faces, defender.bonus, random).total,
    }));
    const tie = tieLine(roll.total, duel);
    if (!duel.attackerWins) {
        const next = loseDribbleAfterRun(state);
        return {
            ok: true,
            state: next,
            resolution: { recovered: true },
            text: narrate(next, tie + LINES.dribbleLose(duel.attack, duel.defense)),
        };
    }
    const next = winDribble(state, actorOf(sheet), kind);
    return { ok: true, state: next, text: narrate(next, tie + LINES.dribbleWin(duel.attack)) };
}

function tieLine(first: number, duel: { attack: number; defense: number; rerolls: number }): string {
    return duel.rerolls
        ? `Empate em ${first}; nova rolagem${duel.rerolls > 1 ? ` (${duel.rerolls} desempates)` : ""}: ${duel.attack} vs ${duel.defense}. ${duel.attack === duel.defense ? "Limite de desempates atingido; vantagem do atacante. " : ""}`
        : "";
}

/**
 * A line defender (`tackler`; "npc" rolls the NPC die, null skips) tries to tackle first; only a shot that beats him
 * reaches the keeper. With `deferKeeper`, the winning total is returned as `headerShot` so the caller queues the save.
 */
function performShot(
    state: MatchState,
    sheet: SheetView,
    placed: boolean,
    defenderBlocks: boolean,
    random: () => number = actionRandom,
    keeperSheet: SheetView | null = null,
    tackler: SheetView | "npc" | null = null,
    deferKeeper = false,
    defense: "desarme" | "carrinho" = "desarme",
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
    let shotTotal = shot.total;
    let passed = "";
    if (tackler) {
        const lineDefender = tackler === "npc" ? null : tackler;
        const marker = oppose(sheet, "desarme", state, lineDefender);
        const block = totalRoll(marker.faces, marker.bonus, random);
        const foul = contact(
            state,
            lineDefender?.discordId ?? "npc:opponent:0",
            defense,
            block.total,
            true,
            random,
            shot.total >= min && shot.total > block.total,
        );
        if (foul && !foul.state.advantageFoul) return foul;
        if (foul) state = foul.state;
        state = tackleClock(state, defense);
        const duel = breakTie(shot.total, block.total, () => ({
            attack: totalRoll(effectiveFaces, bonus(sheet, attr, state.sector, placed), random).total,
            defense: totalRoll(marker.faces, marker.bonus, random).total,
        }));
        const tie = tieLine(shot.total, duel);
        if (!duel.attackerWins) {
            const next = isolatedShot(state, true);
            return {
                ok: true,
                state: next,
                resolution: { recovered: true },
                text: narrate(next, `${tie}Chute travado pela defesa (${duel.attack} vs ${defense} ${duel.defense}).`),
            };
        }
        shotTotal = duel.attack;
        passed = `${tie}Passou pela marcação (${shotTotal} vs ${defense} ${duel.defense}). `;
    }
    if (!hitsMin(shotTotal, min)) {
        const next = isolatedShot(state, defenderBlocks);
        return { ok: true, state: next, text: narrate(next, LINES.isolated()) };
    }
    if (deferKeeper)
        return {
            ok: true,
            state,
            headerShot: shotTotal,
            deferredFrom: "shot",
            text: narrate(state, `${passed}Aguarda defesa do goleiro.`),
        };
    const keeper = oppose(sheet, "defesaGk", state, keeperSheet);
    const gk = totalRoll(keeper.faces, keeper.bonus + keeperAngleBonus(state), random);
    const next = finishShot(state, shotTotal, gk.total, Date.now(), keeperSheet ? actorOf(keeperSheet) : null);
    const kind = resolveGk(shotTotal, gk.total);
    const line =
        kind === "goal"
            ? LINES.shotGoal(shotTotal, gk.total)
            : kind === "corner"
              ? LINES.shotCorner(shotTotal, gk.total)
              : LINES.shotHeld(shotTotal, gk.total);
    return { ok: true, state: next, resolution: { onTarget: true }, text: narrate(next, passed + line) };
}

function performHeader(
    state: MatchState,
    sheet: SheetView,
    kind: "chute" | "dominio" | "passe",
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
    target: ActorRef | null = null,
    deferKeeper = false,
): EngineResult {
    if (!legalHeader(state)) return { ok: false, error: "Cabeceio só após lançamento do GK ou passe longo (bola alta).", state };
    const blocked = assertHumanOnBall(state, sheet);
    if (blocked) return { ok: false, error: blocked === "wo" ? LINES.wo() : blocked, state };
    const roll = totalRoll(faces(sheet, "cabeceio"), bonus(sheet, "cabeceio"), random);
    const minimum = kind === "dominio" ? MINIMA.cabeceioDominio : kind === "passe" ? MINIMA.cabeceioPasse : MINIMA.cabeceioChute;
    const marker = oppose(sheet, "cabeceio", state, opponent);
    const response = totalRoll(marker.faces, marker.bonus, random);
    const foul = contact(
        state,
        opponent?.discordId ?? "npc:opponent:0",
        "cabeceio",
        response.total,
        kind !== "dominio",
        random,
        roll.total >= minimum && roll.total > response.total,
    );
    if (foul && !foul.state.advantageFoul) return foul;
    if (foul) state = foul.state;
    if (roll.total >= minimum && response.total >= roll.total) {
        const next = turnover(kind === "dominio" ? state : tickOffensive(state));
        return {
            ok: true,
            state: next,
            resolution: { recovered: true },
            text: narrate(next, `Cabeceio perdido (${roll.total} vs cabeceio ${response.total}).`),
        };
    }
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
        return { ok: true, state: next, resolution: { completedPass: true }, text: narrate(next, LINES.passOk("de cabeça", roll.total)) };
    }
    if (!hitsMin(roll.total, MINIMA.cabeceioChute) || (state.sector !== 6 && state.sector !== 7 && state.sector !== 5)) {
        const next = isolatedShot({ ...state, needsControl: false }, false);
        return { ok: true, state: next, text: narrate(next, LINES.isolated()) };
    }
    if (deferKeeper)
        return {
            ok: true,
            state,
            headerShot: roll.total,
            text: narrate(state, `Disputa aérea vencida (${roll.total} vs ${response.total}). Aguarda defesa do goleiro.`),
        };
    const keeper = oppose(sheet, "defesaGk", state, null);
    const gk = totalRoll(keeper.faces, keeper.bonus + keeperAngleBonus(state), random);
    const next = finishShot({ ...state, needsControl: false, aerial: false }, roll.total, gk.total);
    const kindGk = resolveGk(roll.total, gk.total);
    const line =
        kindGk === "goal"
            ? LINES.shotGoal(roll.total, gk.total)
            : kindGk === "corner"
              ? LINES.shotCorner(roll.total, gk.total)
              : LINES.shotHeld(roll.total, gk.total);
    return { ok: true, state: next, resolution: { onTarget: true }, text: narrate(next, line) };
}

function performSetPiece(
    state: MatchState,
    sheet: SheetView,
    kind: "fk" | "pen" | "throwin" | "corner" | "gkLaunch",
    random: () => number = actionRandom,
    opponent: SheetView | null = null,
    target: ActorRef | null = null,
): EngineResult {
    const blocked = assertHumanOnBall({ ...state, lastActorKey: null, ballHolder: state.deadBall ? null : state.ballHolder }, sheet);
    if (blocked) return { ok: false, error: blocked, state };
    if (kind === "gkLaunch" && sheet.position !== "gk") return { ok: false, error: "Lançamento é do goleiro.", state };
    if (kind === "gkLaunch") {
        const roll = totalRoll(faces(sheet, "defesaGk"), bonus(sheet, "defesaGk"), random);
        if (!hitsMin(roll.total, MINIMA.gkLaunch))
            return {
                ok: true,
                state: turnover(tickOffensive(state)),
                text: narrate(turnover(tickOffensive(state)), LINES.passOut(roll.total)),
            };
        const { state: next } = completePass(
            { ...state, deadBall: null, phase: "open", ballHolder: actorOf(sheet), consecutiveLongPass: false },
            actorOf(sheet),
            "long",
            99,
            null,
            target,
        );
        return {
            ok: true,
            state: { ...next, aerial: true, needsControl: true, consecutiveLongPass: false },
            resolution: { completedPass: true },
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
                state: isolatedShot({ ...state, deadBall: null }, false),
                text: narrate(isolatedShot({ ...state, deadBall: null }, false), `Pênalti para fora (${roll.total}).`),
            };
        const next = finishShot(
            { ...state, deadBall: null, phase: "open" },
            roll.total,
            gk.total,
            Date.now(),
            opponent ? actorOf(opponent) : null,
        );
        return { ok: true, state: next, resolution: { onTarget: true }, text: narrate(next, `Pênalti ${roll.total} vs ${gk.total}.`) };
    }
    if (kind === "fk") {
        if (state.sector < 5) return { ok: false, error: "Falta só pode ser chutada nos setores 5, 6 e 7. Cobre com `/passe`.", state };
        const min = state.sector >= 6 ? MINIMA.falta67 : MINIMA.falta57;
        const roll = totalRoll(faces(sheet, "cobrancaFalta"), bonus(sheet, "cobrancaFalta"), random);
        if (!hitsMin(roll.total, min))
            return {
                ok: true,
                state: isolatedShot({ ...state, deadBall: null }, false),
                text: narrate(isolatedShot({ ...state, deadBall: null }, false), `Falta para fora (${roll.total}).`),
            };
        const keeper = oppose(sheet, "defesaFalta", state, opponent);
        const gk = totalRoll(keeper.faces, keeper.bonus + keeperAngleBonus(state), random);
        const next = finishShot(
            { ...state, deadBall: null, phase: "open" },
            roll.total,
            gk.total,
            Date.now(),
            opponent ? actorOf(opponent) : null,
        );
        return { ok: true, state: next, resolution: { onTarget: true }, text: narrate(next, `Cobrança ${roll.total} vs ${gk.total}.`) };
    }
    const next: MatchState = {
        ...tickOffensive(state),
        deadBall: null,
        phase: "await_control",
        ballHolder: target ?? actorOf(sheet),
        lastActorKey: actorKey(actorOf(sheet)),
        needsControl: true,
        aerial: kind === "corner",
        hybridReception: kind === "throwin",
        consecutiveLongPass: false,
    };
    return {
        ok: true,
        state: next,
        resolution: { completedPass: true },
        text: narrate(
            next,
            kind === "corner" ? "Escanteio cobrado. Bola alta na área." : "Lateral cobrado. Recepção por domínio ou cabeceio.",
        ),
    };
}

function performDefend(
    state: MatchState,
    sheet: SheetView,
    kind: "desarme" | "carrinho",
    random: () => number = actionRandom,
): EngineResult {
    if (state.phase === "ended") return { ok: false, error: "A partida já acabou.", state };
    if (isSentOff(state, sheet.discordId)) return { ok: false, state, error: "Você foi expulso." };
    if (state.possession !== "npc") return { ok: false, error: "O adversário não está com a bola.", state };
    const npcAttack = totalRoll(npcDie(12, state.npcConst), 0, random);
    const def = totalRoll(faces(sheet, "desarme"), bonus(sheet, "desarme"), random);
    const foul = contact(state, sheet.discordId, kind, def.total, false, random);
    if (foul) return foul;
    state = tackleClock(state, kind);
    if (def.total > npcAttack.total) {
        const next = { ...turnover(state), ballHolder: actorOf(sheet), lastActorKey: null };
        return { ok: true, state: next, text: narrate(next, `Bola recuperada (${def.total} vs ${npcAttack.total}).`) };
    }
    return { ok: true, state, text: narrate(state, `Não chegou (${def.total} vs ${npcAttack.total}).`) };
}

export function rollInjury(random: () => number = Math.random, skillId: RpSkillId | null = null): number {
    if (random() > INJURY_CHANCE) return 0;
    const injuryBonus = skillId && RP_SKILLS[skillId].attrs === "lesao" ? RP_SKILLS[skillId].bonus : 0;
    const d20 = Math.min(20, totalRoll(20, injuryBonus, random).total);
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

function keeperAngleBonus(state: MatchState): number {
    return state.keeperAngle?.side === "npc" ? state.keeperAngle.modifier : 0;
}

function finishAdvantage(result: EngineResult): EngineResult {
    if (result.ok && result.headerShot !== undefined && result.state.advantageFoul)
        return { ...result, text: result.text + " Vantagem: segue a finalização. A infração será registrada ao concluir o lance." };
    if (!result.ok || result.headerShot !== undefined || !result.state.advantageFoul) return result;
    const foul = result.state.advantageFoul;
    const next = recordFoul(result.state, foul.offenderId, foul.kind, foul.roll, foul.card);
    delete next.advantageFoul;
    return {
        ...result,
        state: next,
        resolution: { ...result.resolution, advantage: true },
        text: result.text + " Vantagem aplicada. " + foulText(next).replace(/ (Pênalti|Falta) para o ataque\.$/, ""),
    };
}

function settleResult(before: MatchState, result: EngineResult): EngineResult {
    if (!result.ok || result.headerShot !== undefined) return result;
    const after = settlePeriod(before, result.state);
    if (after.overview && after.half !== before.half) {
        after.overview = { ...after.overview, assist: undefined };
    }
    if (after.overview && after.phase === "ended" && !after.competition && "matchType" in before)
        after.overview = { ...after.overview, ready: true };
    return { ...result, state: after, text: narrate(after, result.text.slice(result.text.indexOf("\n") + 1)) };
}

export function validateAction(state: MatchState, action: import("./types").StreetAction): string | null {
    if (state.phase === "ended" || state.phase === "penalties") return "Este período/jogo não aceita ações de bola.";
    if (action.kind === "gkOut" || action.kind === "headerSave") return null;
    if (state.deadBall) {
        const allowed =
            state.deadBall === "kickoff"
                ? action.kind === "pass" && action.pass === "short"
                : (state.deadBall === "fk" && action.kind === "pass") ||
                  (action.kind === "setPiece" &&
                      (action.piece === state.deadBall || (state.deadBall === "goalkick" && action.piece === "gkLaunch")));
        if (!allowed)
            return `Bola parada: ${state.deadBall}. Use a cobrança correspondente${
                state.deadBall === "kickoff" ? " (passe curto)" : state.deadBall === "fk" ? " (passe ou chute de falta)" : ""
            }.`;
    } else if (action.kind === "setPiece" && action.piece !== "gkLaunch") return "Não há essa cobrança pendente.";
    if (state.phase === "await_dribble" && action.kind !== "dribble") return "Conclua a corrida com /drible e aguarde a defesa.";
    if (action.kind === "dribble" && state.phase !== "await_dribble") return "Use /correr antes de /drible.";
    return null;
}

function expiredMatch(state: MatchState): EngineResult | null {
    const expired = woIfStale(state, Date.now(), WO_MS);
    return expired !== state ? { ok: true, state: expired, text: narrate(expired, LINES.wo()) } : null;
}

function guarded(
    state: MatchState,
    action: import("./types").StreetAction,
    sheet: SheetView,
    opponent: SheetView | null | undefined,
    run: () => EngineResult,
): EngineResult {
    const expired = expiredMatch(state);
    if (expired) return expired;
    const error = validateAction(state, action);
    if (error) return { ok: false, state, error };
    const result = finishAdvantage(run());
    if (result.ok && result.resolution?.recovered && opponent && result.state.possession !== state.possession)
        result.state = { ...result.state, ballHolder: actorOf(opponent), lastActorKey: null };
    if (!result.ok || result.headerShot !== undefined || result.state.endedReason === "wo") return result;
    return settleResult(state, { ...result, state: recordAction(state, result.state, sheet, action, opponent ?? null, result.resolution) });
}
export const applyPass = (...a: Parameters<typeof performPass>): EngineResult =>
    guarded(a[0], { kind: "pass", pass: a[2] }, a[1], a[5], () => performPass(...a));
export const applyRun = (...a: Parameters<typeof performRun>): EngineResult =>
    guarded(a[0], { kind: "run" }, a[1], a[3], () => performRun(...a));
export const applyControl = (...a: Parameters<typeof performControl>): EngineResult =>
    guarded(a[0], { kind: "control" }, a[1], null, () => performControl(...a));
export const applyDribble = (...a: Parameters<typeof performDribble>): EngineResult =>
    guarded(a[0], { kind: "dribble", dribble: a[2] }, a[1], a[4], () => performDribble(...a));
export const applyShot = (...a: Parameters<typeof performShot>): EngineResult =>
    guarded(a[0], { kind: "shot", placed: a[2] }, a[1], typeof a[6] === "object" && a[6] ? a[6] : a[5], () => performShot(...a));
export const applyHeader = (...a: Parameters<typeof performHeader>): EngineResult =>
    guarded(a[0], { kind: "header", header: a[2] }, a[1], a[4], () => performHeader(...a));
export const applySetPiece = (...a: Parameters<typeof performSetPiece>): EngineResult =>
    guarded(a[0], { kind: "setPiece", piece: a[2] }, a[1], a[4], () => performSetPiece(...a));
export const applyDefend = (...a: Parameters<typeof performDefend>): EngineResult => {
    const expired = expiredMatch(a[0]);
    if (expired) return expired;
    const result = performDefend(...a);
    return result.ok ? settleResult(a[0], { ...result, state: recordLegacyDefense(a[0], result.state, a[1].discordId) }) : result;
};

export function applyKeeperAngle(state: MatchState, sheet: SheetView, random: () => number = actionRandom): EngineResult {
    const expired = expiredMatch(state);
    if (expired) return expired;
    if (isSentOff(state, sheet.discordId)) return { ok: false, state, error: "Você foi expulso." };
    if (sheet.position !== "gk") return { ok: false, state, error: "Apenas o goleiro pode fechar o ângulo." };
    if (state.phase === "ended" || state.phase === "penalties" || state.deadBall || state.possession !== "npc" || state.sector < 6)
        return { ok: false, state, error: "Feche o ângulo apenas contra ataque em 6/7 ou 7/7, com a bola em jogo." };
    if (state.keeperAngle) return { ok: false, state, error: "O ângulo já foi preparado para esta finalização." };
    const roll = totalRoll(12, 0, random).total;
    const modifier = roll < 6 ? -1 : roll > 6 ? 1 : 0;
    const next: MatchState = { ...state, keeperAngle: { side: "human", modifier }, lastActionAt: Date.now() };
    return {
        ok: true,
        state: next,
        text: narrate(next, `Fechou o ângulo: d12 = ${roll}. Próxima defesa ${modifier > 0 ? "+" : ""}${modifier}.`),
    };
}

export function applyHeaderSave(
    state: MatchState,
    sheet: SheetView,
    shotTotal: number,
    random: () => number,
    opponent: SheetView | null,
): EngineResult {
    const expired = expiredMatch(state);
    if (expired) return expired;
    if (state.phase === "ended" || state.phase === "penalties") return { ok: false, state, error: "A partida não aceita esta defesa." };
    const keeper = oppose(sheet, "defesaGk", state, opponent);
    const save = totalRoll(keeper.faces, keeper.bonus + keeperAngleBonus(state), random).total;
    const raw = finishAdvantage({
        ok: true,
        state: finishShot(
            { ...state, needsControl: false, aerial: false, hybridReception: false },
            shotTotal,
            save,
            Date.now(),
            opponent ? actorOf(opponent) : null,
        ),
        text: "",
    });
    const next = raw.state;
    const outcome = resolveGk(shotTotal, save);
    return settleResult(state, {
        ok: true,
        state: recordAction(state, next, sheet, { kind: "headerSave", shotTotal }, opponent, {
            onTarget: true,
            advantage: raw.ok && raw.resolution?.advantage,
        }),
        text: narrate(
            next,
            (raw.ok ? raw.text : "") +
                (outcome === "goal"
                    ? LINES.shotGoal(shotTotal, save)
                    : outcome === "corner"
                      ? LINES.shotCorner(shotTotal, save)
                      : LINES.shotHeld(shotTotal, save)),
        ),
    });
}
