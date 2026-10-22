import type { SerieAClub } from "./serieA";

/** Banners 1024x341 em assets/club-banners, gerados por scripts/build-club-banners.cjs. */
export const CLUB_BANNERS: Partial<Record<SerieAClub, { file: string; color: number }>> = {
    Flamengo: { file: "flamengo.jpg", color: 0xd7262b },
    Palmeiras: { file: "palmeiras.jpg", color: 0x3e8e5e },
    "São Paulo": { file: "sao-paulo.jpg", color: 0xc8102e },
    Corinthians: { file: "corinthians.jpg", color: 0xc9ced6 },
    Santos: { file: "santos.jpg", color: 0xc9ced6 },
    Vasco: { file: "vasco.jpg", color: 0xc9ced6 },
    Botafogo: { file: "botafogo.jpg", color: 0xc9ced6 },
    Fluminense: { file: "fluminense.jpg", color: 0x9b1b3a },
    Grêmio: { file: "gremio.jpg", color: 0x2e9bd6 },
    Internacional: { file: "internacional.jpg", color: 0xd6262e },
    "Atlético Mineiro": { file: "atletico-mineiro.jpg", color: 0xc9ced6 },
    Cruzeiro: { file: "cruzeiro.jpg", color: 0x2f6fd6 },
    Bahia: { file: "bahia.jpg", color: 0x1e5bc6 },
    "Athletico Paranaense": { file: "athletico-paranaense.jpg", color: 0xd3242c },
    "Red Bull Bragantino": { file: "red-bull-bragantino.jpg", color: 0xd6263a },
    Vitória: { file: "vitoria.jpg", color: 0xd0242c },
    Chapecoense: { file: "chapecoense.jpg", color: 0x2fbf5f },
    Mirassol: { file: "mirassol.jpg", color: 0xf2c21b },
    Coritiba: { file: "coritiba.jpg", color: 0x1f8a55 },
    Remo: { file: "remo.jpg", color: 0x2e4a7a },
};
