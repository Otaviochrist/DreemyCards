export type SeededTeam = { uuid: string; group: number; seed: number; entryStage?: number };
export type ScheduledGame = { round: number; group: number; tieId: string; leg: number; homeId: string; awayId: string; bye?: boolean };

export function shuffled<T>(input: readonly T[], random = Math.random): T[] {
    const result = [...input];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}
export function roundRobin(teams: SeededTeam[], turns: 1 | 2): ScheduledGame[] {
    const games: ScheduledGame[] = [];
    for (const group of [...new Set(teams.map((t) => t.group))]) {
        const order: (string | null)[] = teams
            .filter((t) => t.group === group)
            .sort((a, b) => a.seed - b.seed)
            .map((t) => t.uuid);
        if (order.length < 2) throw new Error("Cada grupo precisa de pelo menos 2 clubes.");
        if (order.length % 2) order.push(null);
        const rounds = order.length - 1;
        for (let round = 0; round < rounds; round++) {
            for (let i = 0; i < order.length / 2; i++) {
                let a = order[i],
                    b = order[order.length - 1 - i];
                if (!a || !b) continue;
                if ((round + i) % 2) [a, b] = [b, a];
                const tieId = `${group}:${round}:${i}`;
                games.push({ round: round + 1, group, tieId, leg: 1, homeId: a, awayId: b });
                if (turns === 2) games.push({ round: round + 1 + rounds, group, tieId, leg: 2, homeId: b, awayId: a });
            }
            order.splice(1, 0, order.pop()!);
        }
    }
    return games.sort((a, b) => a.round - b.round || a.group - b.group);
}
export function knockout(teams: SeededTeam[], legs: 1 | 2, avoidGroups = false): ScheduledGame[] {
    if (teams.length < 2) throw new Error("Mata-mata precisa de pelo menos 2 classificados.");
    const pool = [...teams],
        size = 2 ** Math.ceil(Math.log2(pool.length)),
        byes = size - pool.length;
    const games: ScheduledGame[] = [];
    for (let i = 0; i < byes; i++) {
        const t = pool.shift()!;
        games.push({ round: 1, group: 0, tieId: `bye:${i}`, leg: 1, homeId: t.uuid, awayId: t.uuid, bye: true });
    }
    function pair(remaining: SeededTeam[]): [SeededTeam, SeededTeam][] | null {
        if (!remaining.length) return [];
        if (avoidGroups) {
            const counts = new Map<number, number>();
            for (const t of remaining) if (!t.entryStage) counts.set(t.group, (counts.get(t.group) ?? 0) + 1);
            if (Math.max(0, ...counts.values()) > remaining.length / 2) return null;
        }
        const home = remaining[0];
        for (let index = 1; index < remaining.length; index++) {
            const away = remaining[index];
            if (avoidGroups && !home.entryStage && !away.entryStage && home.group === away.group) continue;
            const rest = remaining.filter((_, i) => i !== 0 && i !== index),
                tail = pair(rest);
            if (tail) return [[home, away], ...tail];
        }
        return null;
    }
    const pairs = pair(pool);
    if (!pairs)
        throw new Error(
            "Cruzamento sem revanche de grupo é impossível. Confira a prévia com permitir-revanche:true para aceitar explicitamente a exceção.",
        );
    for (const [home, away] of pairs) {
        const tieId = `tie:${games.length}`;
        games.push({ round: 1, group: 0, tieId, leg: 1, homeId: home.uuid, awayId: away.uuid });
        if (legs === 2) games.push({ round: 2, group: 0, tieId, leg: 2, homeId: away.uuid, awayId: home.uuid });
    }
    return games;
}
