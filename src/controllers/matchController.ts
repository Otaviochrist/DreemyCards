export const SKILL_EXPONENT = 2.5;
export const TEAM_CHANCE_FLOOR = 0.25;
export const TEAM_CHANCE_CAP = 0.75;

/** Chance do time 1 ter o lance (quem ataca / marca). Evento gol vs falha continua 50/50. */
export function teamActionChance(h1: number, h2: number): number {
    const w1 = Math.pow(Math.max(h1, 0), SKILL_EXPONENT);
    const w2 = Math.pow(Math.max(h2, 0), SKILL_EXPONENT);
    const sum = w1 + w2;
    if (sum === 0) return 0.5;
    return Math.min(TEAM_CHANCE_CAP, Math.max(TEAM_CHANCE_FLOOR, w1 / sum));
}

export function chooseTeamBySkill(h1: number, h2: number, random: () => number = Math.random): 0 | 1 {
    return random() < teamActionChance(h1, h2) ? 0 : 1;
}
