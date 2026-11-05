import { isFiniteNumber, isNonNegativeInt, isRecord, isStringArray, warnJson, type JsonRecord } from "../functions/jsonGuards";
import type { SheetView } from "../rp/types";
import type { FixtureLineup, LineupSide } from "./settlement";

export const SETUP_STEPS = ["clubes", "regras", "vagas", "premios"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export type Workflow = {
    version?: 1;
    confirmed: SetupStep[];
    activeRound: number;
    closedRound: number;
    revision: number;
    finalOrder?: string[];
};

/** Resultado gravado em `dreemycompetitions_results.result`. Chaves ausentes no JSON continuam ausentes aqui. */
export type StoredFixtureResult = {
    homeGoals?: number;
    awayGoals?: number;
    homePenalties?: number;
    awayPenalties?: number;
    wo?: boolean;
    winnerId?: string | null;
    playerStatistics?: unknown;
    playerActions?: unknown;
};

/**
 * Workflow da edição. `{}`/`null` é rascunho novo (sem aviso). Campo inválido volta ao padrão com aviso;
 * chaves desconhecidas são preservadas para não se perderem na próxima gravação.
 */
export function readWorkflow(value: unknown, context?: string): Workflow {
    const raw: JsonRecord = isRecord(value) ? value : {};
    if (value !== null && value !== undefined && !isRecord(value))
        warnJson("readWorkflow", "workflow não é um objeto; usando o padrão", context);
    const invalid: string[] = [];
    const counter = (key: "activeRound" | "closedRound" | "revision"): number => {
        const current = raw[key];
        if (current === undefined) return 0;
        if (isNonNegativeInt(current)) return current;
        invalid.push(key);
        return 0;
    };
    let confirmed: SetupStep[] = [];
    if (raw.confirmed !== undefined) {
        const steps = Array.isArray(raw.confirmed) ? raw.confirmed : [];
        confirmed = steps.filter((step): step is SetupStep => (SETUP_STEPS as readonly unknown[]).includes(step));
        if (!Array.isArray(raw.confirmed) || confirmed.length !== steps.length) invalid.push("confirmed");
    }
    const workflow: Workflow = {
        ...raw,
        confirmed,
        activeRound: counter("activeRound"),
        closedRound: counter("closedRound"),
        revision: counter("revision"),
    };
    if (raw.version === 1) workflow.version = 1;
    else {
        delete workflow.version;
        if (raw.version !== undefined) invalid.push("version");
    }
    if (raw.finalOrder !== undefined && !isStringArray(raw.finalOrder)) {
        delete workflow.finalOrder;
        invalid.push("finalOrder");
    }
    if (invalid.length) warnJson("readWorkflow", `campos inválidos voltaram ao padrão: ${invalid.join(", ")}`, context);
    return workflow;
}

function isSheetView(value: unknown): value is SheetView {
    return (
        isRecord(value) &&
        typeof value.id === "string" &&
        typeof value.discordId === "string" &&
        typeof value.position === "string" &&
        isRecord(value.dice) &&
        isFiniteNumber(value.fintas) &&
        (value.skillId === null || typeof value.skillId === "string") &&
        isStringArray(value.trained)
    );
}

function isResting(value: unknown): value is LineupSide["resting"] {
    return Array.isArray(value) && value.every((r) => isRecord(r) && typeof r.sheetId === "string" && isFiniteNumber(r.games));
}

/** `sheets` é obrigatório; os demais campos ausentes ou inválidos recebem um padrão que nunca libera a partida. */
function readLineupSide(value: unknown): { side: LineupSide; filled: string[] } | null {
    if (!isRecord(value) || !Array.isArray(value.sheets) || !value.sheets.every(isSheetView)) return null;
    const sheets = value.sheets;
    const filled: string[] = [];
    const pick = <T>(key: string, valid: boolean, current: unknown, fallback: T): T => {
        if (valid) return current as T;
        filled.push(key);
        return fallback;
    };
    return {
        side: {
            sheets,
            captain: pick("captain", typeof value.captain === "string", value.captain, ""),
            players: pick(
                "players",
                isStringArray(value.players),
                value.players,
                sheets.map((s) => s.discordId),
            ),
            resting: pick("resting", isResting(value.resting), value.resting, []),
            ready: pick("ready", typeof value.ready === "boolean", value.ready, false),
            clubId: pick("clubId", value.clubId === null || typeof value.clubId === "string", value.clubId, null),
        },
        filled,
    };
}

/**
 * Escalação congelada da partida. `{}` é jogo ainda não escalado (sem aviso).
 * Lado sem `sheets` válidas é descartado com aviso; lado legado só com fichas é completado com aviso.
 */
export function readLineup(value: unknown, context?: string): FixtureLineup {
    if (value === null || value === undefined) return {};
    if (!isRecord(value)) {
        warnJson("readLineup", "escalação não é um objeto; usando escalação vazia", context);
        return {};
    }
    const lineup: FixtureLineup = {};
    for (const side of ["home", "away"] as const) {
        const entry = value[side];
        if (entry === undefined || entry === null) continue;
        const read = readLineupSide(entry);
        if (!read) {
            warnJson("readLineup", `lado ${side} malformado foi descartado`, context);
            continue;
        }
        if (read.filled.length) warnJson("readLineup", `lado ${side} legado completado: ${read.filled.join(", ")}`, context);
        lineup[side] = read.side;
    }
    return lineup;
}

/** Resultado salvo de uma revisão. JSON ausente devolve `null`; campo numérico inválido é omitido com aviso. */
export function readMatchResult(value: unknown, context?: string): StoredFixtureResult | null {
    if (value === null || value === undefined) return null;
    if (!isRecord(value)) {
        warnJson("readMatchResult", "resultado não é um objeto", context);
        return null;
    }
    const result: StoredFixtureResult = {};
    const invalid: string[] = [];
    for (const key of ["homeGoals", "awayGoals", "homePenalties", "awayPenalties"] as const) {
        const current = value[key];
        if (current === undefined) continue;
        if (isNonNegativeInt(current)) result[key] = current;
        else invalid.push(key);
    }
    if (value.wo !== undefined) {
        if (typeof value.wo === "boolean") result.wo = value.wo;
        else invalid.push("wo");
    }
    if (value.winnerId !== undefined) {
        if (value.winnerId === null || typeof value.winnerId === "string") result.winnerId = value.winnerId;
        else invalid.push("winnerId");
    }
    if (Object.hasOwn(value, "playerStatistics")) result.playerStatistics = value.playerStatistics;
    if (Object.hasOwn(value, "playerActions")) result.playerActions = value.playerActions;
    if (invalid.length) warnJson("readMatchResult", `campos inválidos omitidos: ${invalid.join(", ")}`, context);
    return result;
}
