import { randomUUID } from "node:crypto";
import Redis from "ioredis";

/** Limite de tempo de um comando Redis. A checagem roda antes da confirmação da interação (3 s do Discord). */
export const REDIS_COMMAND_TIMEOUT_MS = 500;
export const REDIS_CONNECT_TIMEOUT_MS = 1_000;
/** Depois de uma falha, o Redis fica fora do caminho por este tempo e o limite em memória responde na hora. */
export const REDIS_BREAKER_MS = 5_000;
const REDIS_RECONNECT_MAX_MS = 5_000;

let breakerUntil = 0;
let degraded = false;

/** Registra a mudança de estado uma vez, sem repetir a cada erro de reconexão. */
function markDegraded(error: unknown): void {
    breakerUntil = Date.now() + REDIS_BREAKER_MS;
    if (degraded) return;
    degraded = true;
    console.warn(`[rateLimit] Redis indisponível; usando limite em memória. ${error instanceof Error ? error.message : String(error)}`);
}
function markHealthy(): void {
    if (!degraded) return;
    degraded = false;
    console.warn("[rateLimit] Redis disponível novamente.");
}

function createRedis(url: string): Redis {
    const client = new Redis(url, {
        lazyConnect: true,
        connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
        commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
        maxRetriesPerRequest: 1,
        // Sem fila offline: comando emitido com a conexão caída falha na hora em vez de esperar a reconexão.
        enableOfflineQueue: false,
        // Comando sem resposta já foi atendido pela memória; não repetir na reconexão.
        autoResendUnfulfilledCommands: false,
        retryStrategy: (times) => Math.min(times * 500, REDIS_RECONNECT_MAX_MS),
    });
    // Sem listener, o ioredis imprime "Unhandled error event" a cada tentativa de reconexão.
    client.on("error", markDegraded);
    // A reconexão segue em segundo plano pelo retryStrategy; a falha inicial só abre o disjuntor.
    void client.connect().catch(markDegraded);
    return client;
}

const redis = process.env.REDIS_URL ? createRedis(process.env.REDIS_URL) : null;

/** Redis só entra no caminho com a conexão pronta e o disjuntor fechado; nos demais casos vale a memória local. */
function usableRedis(): Redis | null {
    if (!redis || redis.status !== "ready" || Date.now() < breakerUntil) return null;
    return redis;
}
/** Encerramento limpo: fecha a conexão sem esperar resposta pendente. Sem Redis configurado, não faz nada. */
export function closeRateLimitRedis(): void {
    redis?.disconnect();
}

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
    const client = usableRedis();
    if (!client) return memoryCheck(config);
    try {
        const result = (await client.eval(
            CONSUME,
            1,
            memoryKey(config.action, config.userId),
            Date.now(),
            Math.ceil(config.windowMs),
            config.limit,
            randomUUID(),
        )) as number[];
        markHealthy();
        return { allowed: Number(result[0]) === 1, remaining: Number(result[1]), resetIn: Number(result[2]) };
    } catch (error) {
        markDegraded(error);
        return memoryCheck(config);
    }
}
export async function resetRateLimit(action: string, userId: string): Promise<void> {
    const key = memoryKey(action, userId);
    const client = usableRedis();
    if (client) {
        try {
            await client.del(key);
        } catch (error) {
            markDegraded(error); // o limite local é liberado logo abaixo
        }
    }
    memory.delete(key);
}
