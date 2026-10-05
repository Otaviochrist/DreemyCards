import Redis from "ioredis";

const redis = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 3 }) : null;

const memory = new Map<string, number[]>();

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
    const key = memoryKey(config.action, config.userId);
    const now = Date.now();
    const cutoff = now - config.windowMs;
    const timestamps = (memory.get(key) ?? []).filter((value) => value > cutoff);

    if (timestamps.length >= config.limit) {
        const oldest = Math.min(...timestamps);
        const resetIn = Math.max(1, oldest + config.windowMs - now);
        return { allowed: false, remaining: 0, resetIn };
    }

    timestamps.push(now);
    memory.set(key, timestamps);
    return { allowed: true, remaining: Math.max(0, config.limit - timestamps.length), resetIn: 0 };
}

export async function checkRateLimit(config: RateLimitConfig): Promise<{ allowed: boolean; remaining: number; resetIn: number }> {
    if (!redis) return memoryCheck(config);

    try {
        const key = memoryKey(config.action, config.userId);
        const now = Date.now();
        const cutoff = now - config.windowMs;

        await redis.zremrangebyscore(key, "-inf", cutoff);
        const count = await redis.zcard(key);

        if (count >= config.limit) {
            const oldest = await redis.zrange(key, "0", "0", "WITHSCORES");
            const resetIn = oldest.length > 1 ? Math.max(0, Number(oldest[1]) + config.windowMs - now) : config.windowMs;
            return { allowed: false, remaining: 0, resetIn };
        }

        await redis.zadd(key, now, `${now}-${Math.random().toString(36).slice(2)}`);
        await redis.expire(key, Math.ceil(config.windowMs / 1000));

        return { allowed: true, remaining: Math.max(0, config.limit - count - 1), resetIn: 0 };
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
            // Fallback silencioso em ambientes sem Redis disponível.
        }
    }
    memory.delete(key);
}
