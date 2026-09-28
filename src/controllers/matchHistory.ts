import type DreemyClient from "../client";

export type SavedMatch = {
    uuid: string;
    challengerId: string;
    opponentId: string;
    challengerTeam: string;
    opponentTeam: string;
    challengerGoals: number;
    opponentGoals: number;
    winnerId: string | null;
    createdAt: Date;
};

export async function listMatchesForUser(
    client: DreemyClient,
    userId: string,
    take = 10,
): Promise<SavedMatch[]> {
    return client.prisma.dreemycards_matches.findMany({
        where: {
            OR: [{ challengerId: userId }, { opponentId: userId }],
        },
        orderBy: { createdAt: "desc" },
        take,
    });
}

export async function listRecentMatches(client: DreemyClient, take = 10): Promise<SavedMatch[]> {
    return client.prisma.dreemycards_matches.findMany({
        orderBy: { createdAt: "desc" },
        take,
    });
}

export function recordForUser(matches: SavedMatch[], userId: string): { wins: number; draws: number; losses: number } {
    let wins = 0;
    let draws = 0;
    let losses = 0;
    for (const match of matches) {
        if (match.winnerId === null) {
            draws += 1;
            continue;
        }
        if (match.winnerId === userId) wins += 1;
        else losses += 1;
    }
    return { wins, draws, losses };
}

export function formatMatchLine(match: SavedMatch, viewerId?: string): string {
    const score = `${match.challengerGoals} - ${match.opponentGoals}`;
    const pair = `${match.challengerTeam} vs ${match.opponentTeam}`;
    let result = "Empate";
    if (match.winnerId === match.challengerId) result = `Vitória ${match.challengerTeam}`;
    if (match.winnerId === match.opponentId) result = `Vitória ${match.opponentTeam}`;
    if (viewerId) {
        if (match.winnerId === null) result = "E";
        else result = match.winnerId === viewerId ? "V" : "D";
    }
    return `${result}  ${pair}  ${score}`;
}

export function ansiMatchLine(match: SavedMatch, userId: string): string {
    const score = `${match.challengerGoals}-${match.opponentGoals}`;
    const pair = `${match.challengerTeam} vs ${match.opponentTeam}`;
    if (match.winnerId === null) return `\u001b[33mE\u001b[0m  ${pair}  ${score}`;
    if (match.winnerId === userId) return `\u001b[32mV\u001b[0m  ${pair}  ${score}`;
    return `\u001b[31mD\u001b[0m  ${pair}  ${score}`;
}
