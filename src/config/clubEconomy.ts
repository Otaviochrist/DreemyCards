export const STARTER_BALANCE = 10_000n;
export const OFFER_TTL_MS = 72 * 60 * 60 * 1000;
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const OWNER_WAGE_PERCENT = 40n;
export const OPERATING_EXPENSE_PERCENT = 20n;

const TIERS = {
    A: { transferBalance: 1_000_000n, weeklyWageCap: 60_000n },
    B: { transferBalance: 750_000n, weeklyWageCap: 45_000n },
    C: { transferBalance: 500_000n, weeklyWageCap: 30_000n },
    D: { transferBalance: 300_000n, weeklyWageCap: 20_000n },
} as const;

const CLUB_TIERS: Record<string, keyof typeof TIERS> = {
    Flamengo: "A",
    Palmeiras: "A",
    Botafogo: "B",
    Corinthians: "B",
    Cruzeiro: "B",
    Fluminense: "B",
    "São Paulo": "B",
    "Athletico Paranaense": "C",
    "Atlético Mineiro": "C",
    Bahia: "C",
    Grêmio: "C",
    Internacional: "C",
    "Red Bull Bragantino": "C",
    Santos: "C",
    Vasco: "C",
    Chapecoense: "D",
    Coritiba: "D",
    Mirassol: "D",
    Remo: "D",
    Vitória: "D",
};

export function budgetForClub(name: string) {
    const tier = CLUB_TIERS[name] ?? "D";
    return { tier, ...TIERS[tier] };
}

/** São Paulo usa UTC-3; segunda-feira 00:00 local = 03:00 UTC. */
export function nextPayrollDate(now: Date): Date {
    const local = new Date(now.getTime() - 3 * 60 * 60 * 1000);
    const days = (8 - local.getUTCDay()) % 7 || 7;
    return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, 3));
}
