import { randomUUID } from "node:crypto";
import Redis from "ioredis";

const redis = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 3 }) : null;
const memory = new Map<string, { timestamps: number[]; expiresAt: number }>();
let lastPrune = 0;
export interface RateLimitConfig {
    action: string;
    userId: string;
    limit: number;
    windowMs: number;
}
function memoryKey(action: string, userId: string): string {
    return `ratelimit:${action}:${userId}`;
}
function memoryCheck(config: RateLimitConfig): { allowed: boolean; remaining: number; resetIn: number } {
    const key = memoryKey(config.action, config.userId),
        now = Date.now();
    if (now - lastPrune > 60_000 || memory.size >= 10_000) {
        for (const [id, entry] of memory) if (entry.expiresAt <= now) memory.delete(id);
        lastPrune = now;
    }
    const timestamps = (memory.get(key)?.timestamps ?? []).filter((value) => value > now - config.windowMs);
    if (timestamps.length >= config.limit)
        return { allowed: false, remaining: 0, resetIn: Math.max(1, timestamps[0] + config.windowMs - now) };
    if (!memory.has(key) && memory.size >= 10_000) return { allowed: false, remaining: 0, resetIn: config.windowMs };
    timestamps.push(now);
    memory.set(key, { timestamps, expiresAt: now + config.windowMs });
    return { allowed: true, remaining: Math.max(0, config.limit - timestamps.length), resetIn: 0 };
}
// Redis executes the complete sliding window atomically across every bot process.
const CONSUME = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
if count >= limit then
    local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
    return {0, 0, math.max(1, tonumber(oldest[2]) + window - now)}
end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return {1, limit - count - 1, 0}
`;
export async function checkRateLimit(config: RateLimitConfig): Promise<{ allowed: boolean; remaining: number; resetIn: number }> {
    if (!Number.isInteger(config.limit) || config.limit < 1 || !Number.isFinite(config.windowMs) || config.windowMs < 1)
        throw new Error("Rate limit inválido.");
    if (!redis) return memoryCheck(config);
    try {
        const result = (await redis.eval(
            CONSUME,
            1,
            memoryKey(config.action, config.userId),
            Date.now(),
            Math.ceil(config.windowMs),
            config.limit,
            randomUUID(),
        )) as number[];
        return { allowed: Number(result[0]) === 1, remaining: Number(result[1]), resetIn: Number(result[2]) };
    } catch {
        return memoryCheck(config);
    }
}
export async function resetRateLimit(action: string, userId: string): Promise<void> {
    const key = memoryKey(action, userId);
    if (redis) {
        try {
            await redis.del(key);
        } catch {
            /* Local fallback remains available. */
        }
    }
    memory.delete(key);
}
