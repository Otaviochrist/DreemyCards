/** Brasileirão Série A — únicos clubes do RP. */
export const SERIE_A_CLUBS = [
    "Flamengo",
    "Palmeiras",
    "São Paulo",
    "Corinthians",
    "Santos",
    "Vasco",
    "Botafogo",
    "Fluminense",
    "Grêmio",
    "Internacional",
    "Atlético Mineiro",
    "Cruzeiro",
    "Bahia",
    "Athletico Paranaense",
    "Red Bull Bragantino",
    "Vitória",
    "Chapecoense",
    "Mirassol",
    "Coritiba",
    "Remo",
] as const;

export type SerieAClub = (typeof SERIE_A_CLUBS)[number];

export function isSerieAClub(name: string): boolean {
    const needle = name.trim().toLowerCase();
    return SERIE_A_CLUBS.some((club) => club.toLowerCase() === needle);
}

export function canonSerieAClub(name: string): string | null {
    const needle = name.trim().toLowerCase();
    return SERIE_A_CLUBS.find((club) => club.toLowerCase() === needle) ?? null;
}

export function suggestSerieA(query: string, taken: ReadonlySet<string> = new Set()): { name: string; value: string }[] {
    const q = query.trim().toLowerCase();
    return SERIE_A_CLUBS.filter((club) => !taken.has(club) && (!q || club.toLowerCase().includes(q)))
        .slice(0, 25)
        .map((club) => ({ name: club, value: club }));
}
