const mockEval = jest.fn();
const mockDel = jest.fn(async () => 1);
jest.mock("ioredis", () => ({ __esModule: true, default: jest.fn(() => ({ eval: mockEval, del: mockDel })) }));

it("uses one atomic Redis operation so a concurrent burst respects limit 1", async () => {
    const previous = process.env.REDIS_URL;
    process.env.REDIS_URL = "redis://test.invalid";
    let count = 0;
    mockEval.mockImplementation(async () => (count++ === 0 ? [1, 0, 0] : [0, 0, 999]));
    try {
        await jest.isolateModulesAsync(async () => {
            const { checkRateLimit } = await import("../src/security/rateLimit.redis");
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
    } finally {
        if (previous === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = previous;
    }
});
it("retains the local limiter if Redis fails", async () => {
    const previous = process.env.REDIS_URL;
    process.env.REDIS_URL = "redis://test.invalid";
    mockEval.mockRejectedValue(new Error("offline"));
    try {
        await jest.isolateModulesAsync(async () => {
            const { checkRateLimit } = await import("../src/security/rateLimit.redis");
            const config = { action: "time", userId: "fallback", limit: 1, windowMs: 1000 };
            expect((await checkRateLimit(config)).allowed).toBe(true);
            expect((await checkRateLimit(config)).allowed).toBe(false);
        });
    } finally {
        if (previous === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = previous;
    }
});
