/** Vaga sem jogador escalado. Uma vaga preenchida guarda o objeto inteiro do jogador. */
export const VAGA_VAZIA = "000000";

/** Quantas vagas cada posição múltipla tem numa escalação de 11. */
export const TAMANHOS = { zag: 4, mc: 3, p: 2 } as const;

export type Jogadores = {
    gol: unknown;
    ca: unknown;
    zag: unknown[];
    mc: unknown[];
    p: unknown[];
};

/** Escalação vazia, igual ao default do schema.prisma. */
export function createEmptyJogadores(): Jogadores {
    return {
        gol: VAGA_VAZIA,
        ca: VAGA_VAZIA,
        zag: Array.from({ length: TAMANHOS.zag }, () => VAGA_VAZIA),
        mc: Array.from({ length: TAMANHOS.mc }, () => VAGA_VAZIA),
        p: Array.from({ length: TAMANHOS.p }, () => VAGA_VAZIA),
    };
}

function slotPreenchido(slot: unknown): boolean {
    return typeof slot === "object" && slot !== null;
}

function arrayCompleta(slots: unknown, tamanho: number): boolean {
    return Array.isArray(slots) && slots.length === tamanho && slots.every(slotPreenchido);
}

/**
 * Uma escalação só está completa com os 11 jogadores. O tamanho dos arrays é
 * verificado porque um array vazio faria `.some()` devolver false e passar como
 * completa uma escalação sem zagueiros, meio-campos ou pontas.
 */
export function isFormationComplete(jogadores: unknown): boolean {
    if (typeof jogadores !== "object" || jogadores === null) return false;
    const escalacao = jogadores as Partial<Jogadores>;
    return slotPreenchido(escalacao.gol)
        && slotPreenchido(escalacao.ca)
        && arrayCompleta(escalacao.zag, TAMANHOS.zag)
        && arrayCompleta(escalacao.mc, TAMANHOS.mc)
        && arrayCompleta(escalacao.p, TAMANHOS.p);
}

const LABELS_ZAG = ["Zagueiro 1", "Zagueiro 2", "Zagueiro 3", "Zagueiro 4"];
const LABELS_MC = ["Meio campo 1", "Meio campo 2", "Meio campo 3"];
const LABELS_P = ["Ponta esquerda", "Ponta direita"];

/** Nomes das vagas ainda vazias, para mensagens de /match. */
export function emptySlotLabels(jogadores: unknown): string[] {
    if (typeof jogadores !== "object" || jogadores === null) return ["escalação"];
    const e = jogadores as Partial<Jogadores>;
    const missing: string[] = [];
    if (!slotPreenchido(e.gol)) missing.push("Goleiro");
    if (!slotPreenchido(e.ca)) missing.push("Centro avante");
    const zag = Array.isArray(e.zag) ? e.zag : [];
    for (let i = 0; i < TAMANHOS.zag; i++) {
        if (!slotPreenchido(zag[i])) missing.push(LABELS_ZAG[i]);
    }
    const mc = Array.isArray(e.mc) ? e.mc : [];
    for (let i = 0; i < TAMANHOS.mc; i++) {
        if (!slotPreenchido(mc[i])) missing.push(LABELS_MC[i]);
    }
    const p = Array.isArray(e.p) ? e.p : [];
    for (let i = 0; i < TAMANHOS.p; i++) {
        if (!slotPreenchido(p[i])) missing.push(LABELS_P[i]);
    }
    return missing;
}
