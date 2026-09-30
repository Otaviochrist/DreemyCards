import type { Raridade } from "../types/player";

/** Pesos por raridade, na ordem de `RARIDADES` (bronze, prata, ouro, especial, secreto). */
export type RarityWeights = readonly [number, number, number, number, number];

/** [overall mínimo, preço de compra, preço de venda], do maior para o menor. Abaixo de 60 vale 0. */
const PRICE_TABLE: ReadonlyArray<readonly [number, number, number]> = [
    [99, 1_000_000_000, 150_000_000],
    [98, 650_000_000, 90_000_000],
    [97, 550_000_000, 60_000_000],
    [96, 400_000_000, 55_000_000],
    [95, 350_000_000, 47_000_000],
    [94, 300_000_000, 43_000_000],
    [93, 250_000_000, 38_000_000],
    [92, 200_000_000, 35_500_000],
    [91, 175_000_000, 32_000_000],
    [90, 150_000_000, 27_500_000],
    [89, 125_000_000, 20_000_000],
    [88, 100_000_000, 15_000_000],
    [87, 90_000_000, 12_500_000],
    [86, 80_000_000, 9_500_000],
    [85, 70_000_000, 8_500_000],
    [84, 55_000_000, 7_000_000],
    [83, 45_500_000, 5_500_000],
    [82, 35_000_000, 4_000_000],
    [81, 30_000_000, 3_500_000],
    [80, 27_500_000, 3_000_000],
    [79, 22_500_000, 2_750_000],
    [78, 20_000_000, 2_500_000],
    [77, 17_500_000, 2_400_000],
    [76, 15_000_000, 2_300_000],
    [75, 12_500_000, 1_800_000],
    [74, 9_000_000, 1_500_000],
    [73, 7_500_000, 1_400_000],
    [72, 6_750_000, 1_200_000],
    [71, 5_500_000, 1_100_000],
    [70, 5_000_000, 1_000_000],
    [68, 4_000_000, 850_000],
    [63, 3_500_000, 750_000],
    [62, 3_000_000, 700_000],
    [61, 2_500_000, 600_000],
    [60, 2_000_000, 500_000],
];

export function priceForOverall(overall: number, type: "compra" | "venda"): number {
    if (!Number.isFinite(overall)) return 0;
    const row = PRICE_TABLE.find(([min]) => overall >= min);
    if (!row) return 0;
    return type === "compra" ? row[1] : row[2];
}

export type PaidPackId = "bronze" | "prata" | "ouro" | "lendario";
export type DailyPackId = "diario" | "assinante" | "booster";

export type PackDefinition = {
    label: string;
    count: number;
    chances: RarityWeights;
    color: number;
    image: string;
};

const CHANCES_BRONZE: RarityWeights = [134, 40, 22, 3, 1];
const CHANCES_PRATA: RarityWeights = [25, 37, 24, 2, 1];

export const PAID_PACKS: Record<PaidPackId, PackDefinition & { price: number }> = {
    bronze: { label: "Bronze", price: 15_000_000, count: 3, chances: CHANCES_BRONZE, color: 0xb87333, image: "bronze-pack.png" },
    prata: { label: "Prata", price: 30_000_000, count: 3, chances: CHANCES_PRATA, color: 0xa8b0b8, image: "silver-pack.png" },
    ouro: { label: "Ouro", price: 50_000_000, count: 4, chances: [15, 34, 34, 4, 2], color: 0xc4a35a, image: "gold-pack.png" },
    lendario: { label: "Lendário", price: 75_000_000, count: 5, chances: [0, 37, 50, 10, 3], color: 0x6c5ce7, image: "legendary-pack.png" },
};

export type CooldownField = "obterCooldown" | "dailyCommonCooldown" | "dailyAssinanteCooldown" | "dailyBoosterCooldown";

export const DAILY_PACKS: Record<
    DailyPackId,
    PackDefinition & {
        cooldownField: CooldownField;
        /** Chave em `vantages` exigida para abrir o pack. */
        requires: "premium" | "booster" | null;
        hint: string;
    }
> = {
    diario: {
        label: "Diário",
        count: 3,
        chances: CHANCES_BRONZE,
        color: 0xb87333,
        image: "bronze-pack.png",
        cooldownField: "dailyCommonCooldown",
        requires: null,
        hint: "grátis a cada 24h",
    },
    assinante: {
        label: "Assinante",
        count: 3,
        chances: CHANCES_PRATA,
        color: 0xa8b0b8,
        image: "silver-pack.png",
        cooldownField: "dailyAssinanteCooldown",
        requires: "premium",
        hint: "vantagem assinante",
    },
    booster: {
        label: "Booster",
        count: 3,
        chances: CHANCES_BRONZE,
        color: 0xb87333,
        image: "bronze-pack.png",
        cooldownField: "dailyBoosterCooldown",
        requires: "booster",
        hint: "vantagem booster",
    },
};

export const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export const OBTER = {
    cooldownMs: 30 * 60 * 1000,
    chances: [55, 27, 14, 2, 1] as RarityWeights,
    decisionTimeoutMs: 60_000,
};

/** Cartas que não podem ser compradas na loja (só em packs e no /obter). */
export const SHOP_BLOCKED_NAMES: ReadonlySet<string> = new Set(["flaxeey", "tudo estranho"]);

/** Tempo entre cartas na revelação de packs. */
export const PACK_REVEAL_DELAY_MS = 5000;

/** Cooldowns anti-spam por usuário (memória do processo). */
export const COMMAND_COOLDOWNS_MS: Record<string, number> = {
    time: 10_000,
    match: 15_000,
};

export const ADMIN_MONEY_MAX = 99_900_000_000;

export const RARITY_LABEL: Record<Raridade, string> = {
    bronze: "Bronze",
    prata: "Prata",
    ouro: "Ouro",
    especial: "Especial",
    secreto: "Secreto",
};
