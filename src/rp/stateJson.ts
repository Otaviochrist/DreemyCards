import { ATTR_DEFAULT, DIE_MAX_TRAINED, DIE_MIN, RP_ATTRS } from "../config/rp";
import { isFiniteNumber, isRecord, isStringArray, warnJson } from "../functions/jsonGuards";
import { emptyDice, type DiceMap, type MatchPhase, type MatchState, type StreetLobbyState, type StreetMatchState } from "./types";

/** Estado de rua ainda não validado como partida: serve ao lobby e às leituras pontuais (convites, narração, guild). */
export type StreetRecord = Partial<StreetMatchState & StreetLobbyState>;

const PHASES: readonly MatchPhase[] = ["open", "await_control", "await_dribble", "dead", "ended", "penalties"];

function clampDie(value: number): number {
    return Math.min(DIE_MAX_TRAINED, Math.max(DIE_MIN - 1, Math.floor(value)));
}

/**
 * Dados da ficha. Atributo ausente ou inválido volta ao padrão; `chuteColocado` legado é fundido em `chute`.
 * Nunca lança: JSON corrompido devolve todos os atributos no padrão.
 */
export function readDiceState(value: unknown, context?: string): DiceMap {
    const base = emptyDice(ATTR_DEFAULT);
    if (value === undefined) return base;
    if (!isRecord(value)) {
        warnJson("readDiceState", "dados não são um objeto; usando o padrão", context);
        return base;
    }
    const invalid: string[] = [];
    for (const attr of RP_ATTRS) {
        if (!(attr in value)) continue;
        const die = Number(value[attr]);
        if (Number.isFinite(die)) base[attr] = clampDie(die);
        else invalid.push(attr);
    }
    if (invalid.length) warnJson("readDiceState", `atributos inválidos (${invalid.join(", ")}) voltaram ao padrão`, context);
    const legacyPlacedShot = Number(value.chuteColocado);
    if (Number.isFinite(legacyPlacedShot)) base.chute = Math.max(base.chute, clampDie(legacyPlacedShot));
    return base;
}

function matchStateProblems(value: Record<string, unknown>): string[] {
    const problems: string[] = [];
    for (const key of ["sector", "humanGoals", "npcGoals"] as const) if (!isFiniteNumber(value[key])) problems.push(key);
    if (![1, 2, 3, 4].includes(value.half as number)) problems.push("half");
    if (value.possession !== "human" && value.possession !== "npc") problems.push("possession");
    if (!PHASES.includes(value.phase as MatchPhase)) problems.push("phase");
    return problems;
}

/**
 * Estado de partida (PvE, rua ou competição). `null`/`undefined` significa sem estado e não gera aviso.
 * Campos centrais inválidos devolvem `null`; um `overview` corrompido é descartado e o restante é preservado.
 * Devolve a mesma referência quando o JSON é válido, para que mutações e regravações sigam funcionando.
 */
export function readMatchState(value: unknown, context?: string): MatchState | null {
    if (value === null || value === undefined) return null;
    if (!isRecord(value)) {
        warnJson("readMatchState", "estado não é um objeto", context);
        return null;
    }
    const problems = matchStateProblems(value);
    if (problems.length) {
        warnJson("readMatchState", `campos centrais inválidos: ${problems.join(", ")}`, context);
        return null;
    }
    const overview = value.overview;
    if (overview !== undefined && !(isRecord(overview) && Array.isArray(overview.events) && isRecord(overview.teams))) {
        warnJson("readMatchState", "overview corrompido foi descartado", context);
        const rest = { ...value };
        delete rest.overview;
        return rest as MatchState;
    }
    return value as MatchState;
}

/**
 * Estado de partida de rua em andamento ou encerrada. Lobby (sem `matchType`) devolve `null` sem aviso.
 */
export function readStreetState(value: unknown, context?: string): StreetMatchState | null {
    if (value === null || value === undefined) return null;
    if (!isRecord(value)) {
        warnJson("readStreetState", "estado não é um objeto", context);
        return null;
    }
    if (value.matchType !== "street") return null;
    const problems: string[] = [];
    if (!isStringArray(value.homePlayers)) problems.push("homePlayers");
    if (!isStringArray(value.awayPlayers)) problems.push("awayPlayers");
    if (typeof value.homeCaptain !== "string") problems.push("homeCaptain");
    if (typeof value.awayCaptain !== "string") problems.push("awayCaptain");
    if (problems.length) {
        warnJson("readStreetState", `campos de rua inválidos: ${problems.join(", ")}`, context);
        return null;
    }
    const state = readMatchState(value, context);
    return state ? (state as StreetMatchState) : null;
}

/** Leitura parcial de `street_matches.state` (lobby ou live), para campos opcionais lidos com `?.`. */
export function readStreetRecord(value: unknown, context?: string): StreetRecord | null {
    if (value === null || value === undefined) return null;
    if (!isRecord(value)) {
        warnJson("readStreetRecord", "estado não é um objeto", context);
        return null;
    }
    return value as StreetRecord;
}

export function isStreetState(state: MatchState): state is StreetMatchState {
    return (state as Partial<StreetMatchState>).matchType === "street";
}
