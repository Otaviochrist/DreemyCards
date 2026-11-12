import {
    POSTER_CACHE_MAX,
    POSTER_CACHE_TTL_MS,
    clearPosterCache,
    preseasonPoster,
    roundPoster,
    type RoundPosterMatch,
} from "../src/ui/roundPoster";

const matches = (score?: { home: number; away: number }): RoundPosterMatch[] => [
    { home: "Flamengo", away: "Palmeiras", score },
    { home: "Clube Sem Escudo", away: "Santos" },
];

// Renderiza imagens reais; com a suíte inteira em paralelo passa do limite padrão de 5 s.
jest.setTimeout(60_000);

describe("pôster da rodada (A-05)", () => {
    beforeEach(() => clearPosterCache());
    afterEach(() => jest.useRealTimers());

    it("gera JPEG na rodada e PNG na pré-temporada", async () => {
        const round = await roundPoster(3, matches());
        expect(round.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
        const preseason = await preseasonPoster(1, matches({ home: 2, away: 1 }), true, 0, 1);
        expect(preseason.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    });

    it("reaproveita o pôster quando nada mudou e renderiza de novo quando o placar muda", async () => {
        const first = await roundPoster(3, matches());
        expect(await roundPoster(3, matches())).toBe(first);
        const withScore = await roundPoster(3, matches({ home: 1, away: 0 }));
        expect(withScore).not.toBe(first);
        expect(withScore.equals(first)).toBe(false);
        expect(await roundPoster(4, matches())).not.toBe(first);
    });

    it("pedidos iguais simultâneos compartilham uma única renderização", async () => {
        const [a, b, c] = await Promise.all([roundPoster(7, matches()), roundPoster(7, matches()), roundPoster(7, matches())]);
        expect(a).toBe(b);
        expect(b).toBe(c);
    });

    it("expira depois do TTL", async () => {
        jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"], now: Date.now() });
        const first = await roundPoster(3, matches());
        jest.setSystemTime(Date.now() + POSTER_CACHE_TTL_MS + 1);
        const second = await roundPoster(3, matches());
        expect(second).not.toBe(first);
        expect(second.equals(first)).toBe(true);
    });

    it("mantém o cache dentro do limite", async () => {
        const first = await roundPoster(1, []);
        for (let round = 2; round <= POSTER_CACHE_MAX + 1; round++) await roundPoster(round, []);
        expect(await roundPoster(POSTER_CACHE_MAX + 1, [])).toBeInstanceOf(Buffer);
        expect(await roundPoster(1, [])).not.toBe(first);
    });
});
