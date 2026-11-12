const mockEval = jest.fn();
const mockDel = jest.fn(async () => 1);
const mockConnect = jest.fn(async () => undefined);
const mockOn = jest.fn();
const mockClient = { eval: mockEval, del: mockDel, connect: mockConnect, on: mockOn, status: "ready" };
const mockRedis = jest.fn((..._args: unknown[]) => mockClient);
jest.mock("ioredis", () => ({ __esModule: true, default: mockRedis }));

/** Carrega o módulo com REDIS_URL definido e devolve as funções; cada teste recebe um estado limpo. */
async function withRedis(run: (limiter: typeof import("../src/security/rateLimit.redis")) => Promise<void>): Promise<void> {
    const previous = process.env.REDIS_URL;
    process.env.REDIS_URL = "redis://test.invalid";
    try {
        await jest.isolateModulesAsync(async () => run(await import("../src/security/rateLimit.redis")));
    } finally {
        if (previous === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = previous;
    }
}

beforeEach(() => {
    mockEval.mockReset();
    mockDel.mockReset().mockResolvedValue(1);
    mockConnect.mockReset().mockResolvedValue(undefined);
    mockOn.mockReset();
    mockRedis.mockClear();
    mockClient.status = "ready";
});
afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
});

it("uses one atomic Redis operation so a concurrent burst respects limit 1", async () => {
    let count = 0;
    mockEval.mockImplementation(async () => (count++ === 0 ? [1, 0, 0] : [0, 0, 999]));
    await withRedis(async ({ checkRateLimit }) => {
        const results = await Promise.all(
            Array.from({ length: 10 }, () => checkRateLimit({ action: "match", userId: "a", limit: 1, windowMs: 1000 })),
        );
        expect(results.filter((r) => r.allowed)).toHaveLength(1);
        expect(mockEval).toHaveBeenCalledTimes(10);
        const [script, keys, key, , window, limit] = mockEval.mock.calls[0];
        expect(script).toContain("ZREMRANGEBYSCORE");
        expect(script).toContain("ZCARD");
        expect(script).toContain("ZADD");
        expect(script).toContain("PEXPIRE");
        expect([keys, key, window, limit]).toEqual([1, "ratelimit:match:a", 1000, 1]);
    });
});
it("retains the local limiter if Redis fails", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockEval.mockRejectedValue(new Error("offline"));
    await withRedis(async ({ checkRateLimit }) => {
        const config = { action: "time", userId: "fallback", limit: 1, windowMs: 1000 };
        expect((await checkRateLimit(config)).allowed).toBe(true);
        expect((await checkRateLimit(config)).allowed).toBe(false);
    });
});

describe("Redis indisponível (A-04)", () => {
    const config = { action: "time", userId: "a04", limit: 1, windowMs: 1000 };

    it("configura limites de tempo curtos, sem fila offline, e registra o listener de erro", async () => {
        await withRedis(async (limiter) => {
            const options = mockRedis.mock.calls[0][1] as Record<string, unknown>;
            expect(options.commandTimeout).toBe(limiter.REDIS_COMMAND_TIMEOUT_MS);
            expect(options.connectTimeout).toBe(limiter.REDIS_CONNECT_TIMEOUT_MS);
            expect(limiter.REDIS_COMMAND_TIMEOUT_MS).toBeLessThanOrEqual(1_000);
            expect(limiter.REDIS_CONNECT_TIMEOUT_MS).toBeLessThanOrEqual(1_000);
            expect(options.enableOfflineQueue).toBe(false);
            expect(options.autoResendUnfulfilledCommands).toBe(false);
            expect(mockOn).toHaveBeenCalledWith("error", expect.any(Function));
            expect(mockConnect).toHaveBeenCalledTimes(1);
        });
    });

    it("não chama o Redis enquanto a conexão não está pronta", async () => {
        mockClient.status = "connecting";
        await withRedis(async ({ checkRateLimit, resetRateLimit }) => {
            expect((await checkRateLimit(config)).allowed).toBe(true);
            expect((await checkRateLimit(config)).allowed).toBe(false);
            await resetRateLimit(config.action, config.userId);
            expect((await checkRateLimit(config)).allowed).toBe(true);
            expect(mockEval).not.toHaveBeenCalled();
            expect(mockDel).not.toHaveBeenCalled();
        });
    });

    it("falha de conexão na inicialização não derruba o processo nem a checagem", async () => {
        jest.spyOn(console, "warn").mockImplementation(() => undefined);
        mockClient.status = "connecting";
        mockConnect.mockRejectedValue(new Error("Connection is closed."));
        await withRedis(async ({ checkRateLimit }) => {
            await Promise.resolve();
            expect((await checkRateLimit(config)).allowed).toBe(true);
        });
    });

    it("depois de uma falha o disjuntor pula o Redis e volta a usá-lo ao fim da espera", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        jest.useFakeTimers();
        await withRedis(async ({ checkRateLimit, REDIS_BREAKER_MS }) => {
            mockEval.mockRejectedValueOnce(new Error("Command timed out"));
            expect((await checkRateLimit({ ...config, userId: "u1" })).allowed).toBe(true);
            expect(mockEval).toHaveBeenCalledTimes(1);

            // disjuntor aberto: as chamadas seguintes vão direto para a memória
            for (let n = 0; n < 5; n++) await checkRateLimit({ ...config, userId: `open-${n}` });
            expect(mockEval).toHaveBeenCalledTimes(1);

            jest.advanceTimersByTime(REDIS_BREAKER_MS + 1);
            mockEval.mockResolvedValue([1, 0, 0]);
            expect((await checkRateLimit({ ...config, userId: "u2" })).allowed).toBe(true);
            expect(mockEval).toHaveBeenCalledTimes(2);

            // um aviso na queda e um na volta, sem repetir a cada erro
            expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([
                expect.stringContaining("Redis indisponível"),
                expect.stringContaining("Redis disponível novamente"),
            ]);
        });
    });

    it("erro emitido pela conexão abre o disjuntor e é registrado uma vez", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
        await withRedis(async ({ checkRateLimit }) => {
            const onError = mockOn.mock.calls.find((call) => call[0] === "error")?.[1] as (error: Error) => void;
            for (let n = 0; n < 10; n++) onError(new Error("connect ECONNREFUSED"));
            expect((await checkRateLimit(config)).allowed).toBe(true);
            expect(mockEval).not.toHaveBeenCalled();
            expect(warn).toHaveBeenCalledTimes(1);
        });
    });
});
