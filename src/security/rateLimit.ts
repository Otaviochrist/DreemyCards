import { resetRateLimit } from "./rateLimit.redis";

/**
 * Libera o cooldown consumido pelo router (`checkRateLimit`), por exemplo quando o comando
 * falhou antes de fazer trabalho pesado. Remove a chave no Redis e a cópia em memória.
 */
export async function resetCooldown(action: string, userId: string): Promise<void> {
    await resetRateLimit(action, userId);
}
