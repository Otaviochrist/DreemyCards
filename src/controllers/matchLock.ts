const occupied = new Set<string>();

export function isPlayerInMatch(userId: string): boolean {
    return occupied.has(userId);
}

/** Tranca os dois duelistas. Devolve false se algum ja estiver ocupado (partida ou desafio pendente). */
export function tryLockMatch(userId1: string, userId2: string): boolean {
    if (occupied.has(userId1) || occupied.has(userId2)) return false;
    occupied.add(userId1);
    occupied.add(userId2);
    return true;
}

export function unlockMatch(userId1: string, userId2: string): void {
    occupied.delete(userId1);
    occupied.delete(userId2);
}
