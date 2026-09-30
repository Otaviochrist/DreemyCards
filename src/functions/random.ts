/** Sorteia um item com probabilidade proporcional ao seu peso. Pesos <= 0 nunca saem. */
export function weightedPick<T>(values: readonly T[], weights: readonly number[], random: () => number = Math.random): T | undefined {
    const total = weights.reduce((sum, weight, index) => (index < values.length && weight > 0 ? sum + weight : sum), 0);
    if (total <= 0) return undefined;
    let roll = random() * total;
    let lastPositive: T | undefined;
    for (let index = 0; index < values.length; index++) {
        const weight = weights[index] ?? 0;
        if (weight <= 0) continue;
        if (roll < weight) return values[index];
        roll -= weight;
        lastPositive = values[index];
    }
    return lastPositive;
}

export function pickRandom<T>(values: readonly T[], random: () => number = Math.random): T | undefined {
    if (values.length === 0) return undefined;
    return values[Math.floor(random() * values.length)];
}

export function randomInt(min: number, max: number, random: () => number = Math.random): number {
    return Math.floor(random() * (max - min + 1)) + min;
}
