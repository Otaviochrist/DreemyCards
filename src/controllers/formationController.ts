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
