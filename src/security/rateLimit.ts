const lastUse = new Map<string, number>();

/**
 * Anti-spam em memória: devolve 0 e registra o uso se o usuário pode executar,
 * ou os milissegundos restantes se ainda está em cooldown.
 */
export function consumeCooldown(bucket: string, userId: string, cooldownMs: number, now = Date.now()): number {
    const key = `${bucket}:${userId}`;
    const last = lastUse.get(key);
    if (last !== undefined && now - last < cooldownMs) return cooldownMs - (now - last);
    lastUse.set(key, now);
    if (lastUse.size > 10_000) {
        for (const [entry, timestamp] of lastUse) {
            if (now - timestamp > 10 * 60_000) lastUse.delete(entry);
        }
    }
    return 0;
}

/** Libera o cooldown, por exemplo quando o comando falhou antes de fazer trabalho pesado. */
export function resetCooldown(bucket: string, userId: string): void {
    lastUse.delete(`${bucket}:${userId}`);
}
