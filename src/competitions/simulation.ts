/** Chances aprovadas para simulação administrativa. O motor dos jogos disputados não usa esta tabela. */
export const SIMULATION_CHANCES = [
    [35, 30, 35],
    [45, 30, 25],
    [55, 25, 20],
    [65, 20, 15],
    [70, 20, 10],
    [75, 15, 10],
] as const;
export function simulateScore(home: number, away: number, random: () => number = Math.random) {
    if (![home, away].every((n) => Number.isInteger(n) && n >= 0 && n <= 5)) throw new Error("Força: 0–5.");
    const [win, draw] = SIMULATION_CHANCES[Math.abs(home - away)];
    const roll = random() * 100;
    const favoriteHome = home >= away;
    const result = roll < win ? (favoriteHome ? "home" : "away") : roll < win + draw ? "draw" : favoriteHome ? "away" : "home";
    // Placar plausível condicionado ao desfecho sorteado; não aplica bônus de mando.
    const goals = Math.floor(random() * 4);
    const margin = 1 + Math.floor(random() * 3);
    return { homeGoals: result === "home" ? goals + margin : goals, awayGoals: result === "away" ? goals + margin : goals };
}
