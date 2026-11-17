export {};

const mockEntries = new Set<string>();
const mockEval = jest.fn<Promise<unknown>, unknown[]>();
const mockDel = jest.fn<Promise<number>, [string]>();
const mockClient = {
    status: "ready",
    eval: mockEval,
    del: mockDel,
    connect: jest.fn(async () => undefined),
    on: jest.fn(),
    disconnect: jest.fn(),
};
jest.mock("ioredis", () => ({ __esModule: true, default: jest.fn(() => mockClient) }));

type Limiter = typeof import("../../security/rateLimit.redis");
type Cooldown = typeof import("../../security/rateLimit");
const config = { action: "match", userId: "beta", limit: 1, windowMs: 15_000 };

async function backend(redis: boolean, run: (limiter: Limiter, cooldown: Cooldown) => Promise<void>) {
    const previous = process.env.REDIS_URL;
    if (redis) process.env.REDIS_URL = "redis://test.invalid";
    else delete process.env.REDIS_URL;
    try {
        await jest.isolateModulesAsync(async () => {
            const limiter = await import("../../security/rateLimit.redis");
            try {
                await run(limiter, await import("../../security/rateLimit"));
            } finally {
                limiter.closeRateLimitRedis();
            }
        });
    } finally {
        if (previous === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = previous;
    }
}

beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockEntries.clear();
    mockClient.status = "ready";
    mockEval.mockReset().mockImplementation(async (_script, _count, key) => {
        if (typeof key !== "string") throw new Error("Chave Redis inválida na fixture.");
        if (mockEntries.has(key)) return [0, 0, 15_000];
        mockEntries.add(key);
        return [1, 0, 0];
    });
    mockDel.mockReset().mockImplementation(async (key) => (mockEntries.delete(key) ? 1 : 0));
});
afterEach(() => jest.restoreAllMocks());

test("R06/A20: resetCooldown libera o mesmo fallback em memória usado pelo router", async () => {
    await backend(false, async ({ checkRateLimit }, { resetCooldown }) => {
        expect((await checkRateLimit(config)).allowed).toBe(true);
        expect((await checkRateLimit(config)).allowed).toBe(false);
        await resetCooldown(config.action, config.userId);
        expect((await checkRateLimit(config)).allowed).toBe(true);
        expect(mockEval).not.toHaveBeenCalled();
    });
});

test("A20: resetCooldown remove a chave Redis usada para consumir o cooldown", async () => {
    await backend(true, async ({ checkRateLimit }, { resetCooldown }) => {
        expect((await checkRateLimit(config)).allowed).toBe(true);
        expect((await checkRateLimit(config)).allowed).toBe(false);
        await resetCooldown(config.action, config.userId);
        expect((await checkRateLimit(config)).allowed).toBe(true);
        expect(mockDel).toHaveBeenCalledWith("ratelimit:match:beta");
    });
});

test.each(["connecting", "failed"] as const)("A20: Redis %s usa memória e reset libera essa mesma memória", async (state) => {
    if (state === "connecting") mockClient.status = "connecting";
    else mockEval.mockRejectedValue(new Error("Redis indisponível"));
    await backend(true, async ({ checkRateLimit }, { resetCooldown }) => {
        expect((await checkRateLimit(config)).allowed).toBe(true);
        await resetCooldown(config.action, config.userId);
        expect((await checkRateLimit(config)).allowed).toBe(true);
        expect(mockDel).not.toHaveBeenCalled();
    });
});

test("A20: reset não libera o cooldown de outro usuário nem de outro comando", async () => {
    await backend(false, async ({ checkRateLimit }, { resetCooldown }) => {
        const otherUser = { ...config, userId: "outro" },
            otherAction = { ...config, action: "time" };
        await Promise.all([config, otherUser, otherAction].map(checkRateLimit));
        await resetCooldown(config.action, config.userId);
        expect((await checkRateLimit(config)).allowed).toBe(true);
        expect((await checkRateLimit(otherUser)).allowed).toBe(false);
        expect((await checkRateLimit(otherAction)).allowed).toBe(false);
    });
});

test("A20: falha no DEL não propaga e ainda limpa o fallback local", async () => {
    let now = 10_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    mockEval.mockRejectedValueOnce(new Error("Redis caiu"));
    mockDel.mockRejectedValue(new Error("DEL indisponível"));
    await backend(true, async ({ checkRateLimit, REDIS_BREAKER_MS }, { resetCooldown }) => {
        expect((await checkRateLimit(config)).allowed).toBe(true);
        now += REDIS_BREAKER_MS + 1;
        await expect(Promise.resolve(resetCooldown(config.action, config.userId))).resolves.toBeUndefined();
        expect(mockDel).toHaveBeenCalledTimes(1);
        expect((await checkRateLimit(config)).allowed).toBe(true);
    });
});

test("A20: sem reset o cooldown só libera quando a janela termina", async () => {
    let now = 10_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    await backend(false, async ({ checkRateLimit }) => {
        expect((await checkRateLimit(config)).allowed).toBe(true);
        now += config.windowMs - 1;
        expect(await checkRateLimit(config)).toEqual({ allowed: false, remaining: 0, resetIn: 1 });
        now += 1;
        expect((await checkRateLimit(config)).allowed).toBe(true);
    });
});
