import type { Raridade } from "../types/player";

/** Pesos por raridade, na ordem de `RARIDADES` (bronze, prata, ouro, especial, secreto). */
export type RarityWeights = readonly [number, number, number, number, number];

/** [overall mínimo, preço de compra em reais], do maior para o menor. Abaixo de 60 vale 0. */
const PRICE_TABLE: ReadonlyArray<readonly [number, number]> = [
    [99, 200_000],
    [98, 130_000],
    [97, 110_000],
    [96, 80_000],
    [95, 70_000],
    [94, 60_000],
    [93, 50_000],
    [92, 40_000],
    [91, 35_000],
    [90, 30_000],
    [89, 25_000],
    [88, 20_000],
    [87, 18_000],
    [86, 16_000],
    [85, 14_000],
    [84, 11_000],
    [83, 9_100],
    [82, 7_000],
    [81, 6_000],
    [80, 5_500],
    [79, 4_500],
    [78, 4_000],
    [77, 3_500],
    [76, 3_000],
    [75, 2_500],
    [74, 1_800],
    [73, 1_500],
    [72, 1_350],
    [71, 1_100],
    [70, 1_000],
    [68, 800],
    [63, 700],
    [62, 600],
    [61, 500],
    [60, 400],
];

export function priceForOverall(overall: number, type: "compra" | "venda"): number {
    if (!Number.isFinite(overall)) return 0;
    const row = PRICE_TABLE.find(([min]) => overall >= min);
    if (!row) return 0;
    const buy = row[1];
    return type === "compra" ? buy : Math.max(1, Math.round(buy / 100));
}

export type PaidPackId = "bronze" | "prata" | "ouro" | "lendario";
export type DailyPackId = "diario";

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
    bronze: { label: "Bronze", price: 3_000, count: 3, chances: CHANCES_BRONZE, color: 0xb87333, image: "bronze-pack-premium.png" },
    prata: { label: "Prata", price: 6_000, count: 3, chances: CHANCES_PRATA, color: 0xa8b0b8, image: "silver-pack-premium.png" },
    ouro: { label: "Ouro", price: 10_000, count: 4, chances: [15, 34, 34, 4, 2], color: 0xc4a35a, image: "gold-pack-premium.png" },
    lendario: {
        label: "Lendário",
        price: 15_000,
        count: 5,
        chances: [0, 37, 50, 10, 3],
        color: 0x6c5ce7,
        image: "legendary-pack-premium.png",
    },
};

export type CooldownField = "obterCooldown" | "dailyCommonCooldown";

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
        image: "bronze-pack-premium.png",
        cooldownField: "dailyCommonCooldown",
        requires: null,
        hint: "grátis a cada 24h",
    },
};

export const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export const OBTER = {
    cooldownMs: 60 * 60 * 1000,
    chances: [55, 27, 14, 2, 1] as RarityWeights,
    decisionTimeoutMs: 60_000,
};

/** Cartas que não podem ser compradas na loja (só em packs e no /obter). */
export const SHOP_BLOCKED_NAMES: ReadonlySet<string> = new Set(["flaxeey", "tudo estranho"]);

/** Tempo entre cartas na revelação de packs. */
export const PACK_REVEAL_DELAY_MS = 5000;

/** Cooldowns anti-spam por usuário. Usa Redis quando REDIS_URL existe; sem ele (ou se falhar), memória do processo. */
export const COMMAND_COOLDOWNS_MS: Record<string, number> = {
    time: 10_000,
    match: 15_000,
};

export const ADMIN_MONEY_MAX = 20_000_000;

export const RARITY_LABEL: Record<Raridade, string> = {
    bronze: "Bronze",
    prata: "Prata",
    ouro: "Ouro",
    especial: "Especial",
    secreto: "Secreto",
};
