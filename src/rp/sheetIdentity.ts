/** Identity shares the sheet stats JSON with appearance; no schema change required. */
export function sheetPlayerName(stats: unknown): string | null {
    if (!stats || typeof stats !== "object" || Array.isArray(stats)) return null;
    const name = (stats as Record<string, unknown>).playerName;
    return typeof name === "string" && name.trim() ? name.trim() : null;
}

export function normalizePlayerName(value: string): string | null {
    const name = value.normalize("NFC").replace(/\s+/g, " ").trim();
    return name.length >= 2 && name.length <= 40 && !Array.from(name).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
        ? name
        : null;
}

export function withPlayerName(stats: unknown, playerName: string): Record<string, unknown> {
    const previous = stats && typeof stats === "object" && !Array.isArray(stats) ? (stats as Record<string, unknown>) : {};
    return { ...previous, playerName };
}

export type PlayerGender = "homem" | "mulher";

export function parsePlayerGender(value: unknown): PlayerGender | undefined {
    return value === "homem" || value === "mulher" ? value : undefined;
}

export function sheetPlayerGender(stats: unknown): PlayerGender | undefined {
    if (!stats || typeof stats !== "object" || Array.isArray(stats)) return undefined;
    return parsePlayerGender((stats as Record<string, unknown>).playerGender);
}
