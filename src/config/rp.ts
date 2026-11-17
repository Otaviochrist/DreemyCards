/** Números do RP v1. O beta pode mudar sem reescrever o motor. */

export const RP_ATTRS = [
    "passe",
    "dominio",
    "chute",
    "cobrancaFalta",
    "drible",
    "correr",
    "penalti",
    "defesaGk",
    "desarme",
    "cabeceio",
    "cavarFalta",
    "defesaPenalti",
    "defesaFalta",
] as const;

export type RpAttr = (typeof RP_ATTRS)[number];

export const RP_POSITIONS = ["gk", "zag", "mc", "p", "ca"] as const;
export type RpPosition = (typeof RP_POSITIONS)[number];

export const RP_POSITION_LABEL: Record<RpPosition, string> = {
    gk: "Goleiro",
    zag: "Zagueiro",
    mc: "Meio-campo",
    p: "Ponta",
    ca: "Centro-avante",
};

export const POSITION_STARTING_TRAINING: Record<RpPosition, RpAttr> = {
    gk: "defesaGk",
    zag: "desarme",
    mc: "passe",
    p: "drible",
    ca: "chute",
};

export const RP_ATTR_LABEL: Record<RpAttr, string> = {
    passe: "Passe",
    dominio: "Domínio",
    chute: "Chute",
    cobrancaFalta: "Cobrança de falta",
    drible: "Drible",
    correr: "Correr",
    penalti: "Pênalti",
    defesaGk: "Defesa (goleiro)",
    desarme: "Desarme",
    cabeceio: "Cabeceio",
    cavarFalta: "Cavar falta",
    defesaPenalti: "Defesa de pênalti",
    defesaFalta: "Defesa de falta",
};

export const ATTR_GROUPS: { name: string; attrs: readonly RpAttr[] }[] = [
    { name: "Ataque", attrs: ["chute", "cabeceio", "drible"] },
    { name: "Bola", attrs: ["passe", "dominio", "correr"] },
    { name: "Defesa", attrs: ["desarme", "defesaGk", "defesaPenalti", "defesaFalta"] },
    { name: "Paradas", attrs: ["cobrancaFalta", "penalti", "cavarFalta"] },
];

export const DIE_MIN = 12;
export const DIE_MAX_TRAINED = 17;
export const DIE_MAX_PLACED_SHOT = 16;
export const OFF_POSITION_PENALTY = 2;
export const OFF_POSITION_FLOOR = 11;
export const TRAINABLE_SLOTS = 3;
export const ATTR_DEFAULT = 12;
export const SECTORS = 7;
export const KICKOFF_SECTOR = 4;
export const ACTIONS_PER_HALF = 21;
export const HALVES = 2;
export const CLUB_HUMANS_MIN = 2;
export const CLUB_HUMANS_MAX = 7;
export const STUCK_MS = 10 * 60_000;
export const WO_MS = 24 * 60 * 60_000;
export const FITNESS_THRESHOLD = 14;
export const FITNESS_MISS_OFFICIALS = 2;
export const RESPEC_FIRST_FREE = true;
export const RESPEC_BASE_PRICE = 10_000n;
export const XP_PER_MATCH = 1;
export const XP_PER_ROLL_UPGRADE = 5;
export const TRAINING_OUTCOME_CHANCES = {
    normal: 197,
    poor: 1,
    good: 1,
    injury: 1,
} as const;
export const INJURY_CHANCE = 0.08;
export const NPC_DEFAULT_CONST = 0;

/** Placeholders até o beta. d12: 1–4 = 2★, 5–8 = 3★, 9–12 = 4★. */
export function starsFromCreationRoll(roll: number): number {
    if (roll <= 4) return 2;
    if (roll <= 8) return 3;
    return roll === 12 ? 5 : 4;
}

export const STARS_MAX = 8;

export const MINIMA = {
    passeCurto: 3,
    passeLongo: 7,
    correr: 3,
    dominio: 3,
    chute: 7,
    chuteArea: 5,
    chuteColocado: 7,
    chuteColocadoLongo: 8,
    caneta: 5,
    avancar: 8,
    chapeu: 6,
    pedalada: 5,
    confundir: 8,
    carrinho: 7,
    gkLaunch: 5,
    falta67: 7,
    falta57: 11,
    penalti: 6,
    cabeceioChute: 6,
    cabeceioDominio: 4,
    cabeceioPasse: 7,
} as const;

export const DRIBBLE_STARS = {
    caneta: 3,
    avancar: 2,
    chapeu: 3,
    pedalada: 3,
    confundir: 2,
} as const;

export type RpSkillId =
    | "passe_acucarado"
    | "chute_potente"
    | "dribles_ferozes"
    | "velocista"
    | "batedor_falta"
    | "cobrador_penalti"
    | "muralha"
    | "desarmes_calibrados"
    | "chute_preciso"
    | "forca_cabeceio"
    | "cavador_falta"
    | "mao_de_ouro"
    | "defesa_divina"
    | "canelas_aco";

export const RP_SKILLS: Record<RpSkillId, { name: string; bonus: number; attrs: readonly RpAttr[] | "chute_preciso" | "lesao" }> = {
    passe_acucarado: { name: "Passe açucarado", bonus: 1, attrs: ["passe"] },
    chute_potente: { name: "Chute potente", bonus: 1, attrs: ["chute"] },
    dribles_ferozes: { name: "Dribles ferozes", bonus: 1, attrs: ["drible"] },
    velocista: { name: "Velocista", bonus: 1, attrs: ["correr"] },
    batedor_falta: { name: "Batedor de falta", bonus: 2, attrs: ["cobrancaFalta"] },
    cobrador_penalti: { name: "Cobrador de pênalti", bonus: 2, attrs: ["penalti"] },
    muralha: { name: "Muralha", bonus: 1, attrs: ["defesaGk"] },
    desarmes_calibrados: { name: "Desarmes calibrados", bonus: 1, attrs: ["desarme"] },
    chute_preciso: { name: "Chute preciso", bonus: 2, attrs: "chute_preciso" },
    forca_cabeceio: { name: "Força no cabeceio", bonus: 2, attrs: ["cabeceio"] },
    cavador_falta: { name: "Cavador de falta", bonus: 2, attrs: ["cavarFalta"] },
    mao_de_ouro: { name: "Mão de ouro", bonus: 2, attrs: ["defesaPenalti"] },
    defesa_divina: { name: "Defesa divina", bonus: 2, attrs: ["defesaFalta"] },
    canelas_aco: { name: "Canelas de aço", bonus: 5, attrs: "lesao" },
};

const isSkillId = (id: string): id is RpSkillId => Object.hasOwn(RP_SKILLS, id);

/** Atributos que a UI oferece como escolha nova. `cavarFalta` fica oculto (sem efeito no motor), mas segue em `RP_ATTRS` para fichas antigas. */
export const SELECTABLE_RP_ATTRS: readonly RpAttr[] = RP_ATTRS.filter((attr) => attr !== "cavarFalta");
/** Habilidades oferecidas como escolha nova; `cavador_falta` fica oculta, mas segue em `RP_SKILLS` para fichas antigas. */
export const SELECTABLE_SKILL_IDS: readonly RpSkillId[] = Object.keys(RP_SKILLS)
    .filter(isSkillId)
    .filter((id) => id !== "cavador_falta");

export function skillCaption(id: RpSkillId): string {
    const skill = RP_SKILLS[id];
    if (skill.attrs === "lesao") return `${skill.name} · +${skill.bonus} faces no dado de lesão`;
    if (skill.attrs === "chute_preciso")
        return `${skill.name} · +${skill.bonus} faces no chute colocado (base até d${DIE_MAX_PLACED_SHOT})`;
    if (id === "chute_potente") return `${skill.name} · +${skill.bonus} faces no chute normal`;
    return `${skill.name} · +${skill.bonus} faces em ${skill.attrs.map((attr) => RP_ATTR_LABEL[attr]).join(", ")}`;
}

export type InjuryBand = { min: number; max: number; games: number | "roll13" };

export const INJURY_TABLE: readonly InjuryBand[] = [
    { min: 13, max: 20, games: 0 },
    { min: 7, max: 12, games: "roll13" },
    { min: 3, max: 6, games: 5 },
    { min: 1, max: 2, games: 7 },
];
