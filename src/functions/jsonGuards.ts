export type JsonRecord = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonRecord {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
}

export function isFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

export function isNonNegativeInt(value: unknown): value is number {
    return Number.isSafeInteger(value) && (value as number) >= 0;
}

const WARNED_MAX = 500;
const warned = new Set<string>();

/** Workers releem o mesmo registro a cada ciclo; cada aviso distinto é emitido uma única vez. */
export function warnJson(reader: string, reason: string, context?: string): void {
    const key = `${reader}|${reason}|${context ?? ""}`;
    if (warned.has(key)) return;
    if (warned.size >= WARNED_MAX) warned.clear();
    warned.add(key);
    console.warn(`[jsonReader] ${reader}: ${reason}${context ? ` (${context})` : ""}`);
}

export function resetJsonWarnings(): void {
    warned.clear();
}
