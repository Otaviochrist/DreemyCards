import type { SERIE_A_CLUBS } from "./serieA";

/** Initial RP balance for the 2026 clubs; these are editable tiers, not live standings. */
export const SERIE_A_STRENGTH: Record<(typeof SERIE_A_CLUBS)[number], 0 | 1 | 2 | 3> = {
    Flamengo: 3,
    Palmeiras: 3,
    "São Paulo": 2,
    Corinthians: 2,
    Santos: 1,
    Vasco: 1,
    Botafogo: 2,
    Fluminense: 2,
    Grêmio: 1,
    Internacional: 1,
    "Atlético Mineiro": 2,
    Cruzeiro: 2,
    Bahia: 2,
    "Athletico Paranaense": 1,
    "Red Bull Bragantino": 1,
    Vitória: 0,
    Chapecoense: 0,
    Mirassol: 0,
    Coritiba: 0,
    Remo: 0,
};
