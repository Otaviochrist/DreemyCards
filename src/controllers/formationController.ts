import type { Catalog, Player, Posicao } from "../types/player";

/** Vaga sem jogador escalado. Uma vaga preenchida guarda o objeto inteiro do jogador. */
export const VAGA_VAZIA = "000000";

/** Quantas vagas cada posição múltipla tem numa escalação de 11. */
export const TAMANHOS = { zag: 4, mc: 3, p: 2 } as const;

export type Slot = Player | typeof VAGA_VAZIA;

export type Jogadores = {
    gol: Slot;
    ca: Slot;
    zag: Slot[];
    mc: Slot[];
    p: Slot[];
};

export type SlotKey = keyof Jogadores;

export type PositionDef = {
    /** Valor da opção em `/position`. */
    choice: string;
    label: string;
    key: SlotKey;
    /** Índice dentro do array para zag/mc/p; null para gol e ca. */
    index: number | null;
    pos: Posicao;
};

/** As 11 vagas, na ordem de exibição (goleiro até centro-avante). */
export const POSITIONS: readonly PositionDef[] = [
    { choice: "goleiro", label: "Goleiro", key: "gol", index: null, pos: "gk" },
    { choice: "zagueiro_1", label: "Zagueiro 1", key: "zag", index: 0, pos: "zag" },
    { choice: "zagueiro_2", label: "Zagueiro 2", key: "zag", index: 1, pos: "zag" },
    { choice: "zagueiro_3", label: "Zagueiro 3", key: "zag", index: 2, pos: "zag" },
    { choice: "zagueiro_4", label: "Zagueiro 4", key: "zag", index: 3, pos: "zag" },
    { choice: "meio_campo_1", label: "Meio-campo 1", key: "mc", index: 0, pos: "mc" },
    { choice: "meio_campo_2", label: "Meio-campo 2", key: "mc", index: 1, pos: "mc" },
    { choice: "meio_campo_3", label: "Meio-campo 3", key: "mc", index: 2, pos: "mc" },
    { choice: "ponta_esquerda", label: "Ponta esquerda", key: "p", index: 0, pos: "p" },
    { choice: "ponta_direita", label: "Ponta direita", key: "p", index: 1, pos: "p" },
    { choice: "centro_avante", label: "Centro-avante", key: "ca", index: null, pos: "ca" },
];

export const POSITION_NAMES: Record<Posicao, string> = {
    gk: "Goleiro",
    zag: "Zagueiro",
    mc: "Meio-campo",
    p: "Ponta",
    ca: "Centro-avante",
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

export function isFilled(slot: unknown): slot is Player {
    return typeof slot === "object" && slot !== null;
}

function normalizeArray(slots: unknown, size: number): Slot[] {
    const source = Array.isArray(slots) ? slots : [];
    return Array.from({ length: size }, (_, index) => (isFilled(source[index]) ? source[index] : VAGA_VAZIA));
}

/** Converte o JSON salvo em `jogadores` numa escalação com todos os arrays no tamanho certo. */
export function normalizeLineup(raw: unknown): Jogadores {
    const value = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Record<SlotKey, unknown>>;
    return {
        gol: isFilled(value.gol) ? value.gol : VAGA_VAZIA,
        ca: isFilled(value.ca) ? value.ca : VAGA_VAZIA,
        zag: normalizeArray(value.zag, TAMANHOS.zag),
        mc: normalizeArray(value.mc, TAMANHOS.mc),
        p: normalizeArray(value.p, TAMANHOS.p),
    };
}

export function getSlot(lineup: Jogadores, def: PositionDef): Slot {
    if (def.index === null) return lineup[def.key] as Slot;
    return (lineup[def.key] as Slot[])[def.index];
}

/** Devolve uma cópia da escalação com a vaga alterada. */
export function setSlot(lineup: Jogadores, def: PositionDef, value: Slot): Jogadores {
    const next: Jogadores = { ...lineup, zag: [...lineup.zag], mc: [...lineup.mc], p: [...lineup.p] };
    if (def.index === null) {
        (next[def.key] as Slot) = value;
    } else {
        (next[def.key] as Slot[])[def.index] = value;
    }
    return next;
}

export function lineupEntries(lineup: Jogadores): Array<{ def: PositionDef; slot: Slot }> {
    return POSITIONS.map((def) => ({ def, slot: getSlot(lineup, def) }));
}

export function lineupPlayers(lineup: Jogadores): Player[] {
    return lineupEntries(lineup)
        .map(({ slot }) => slot)
        .filter(isFilled);
}

export function lineupHasPlayer(lineup: Jogadores, playerId: string): boolean {
    return lineupPlayers(lineup).some((player) => player.id === playerId);
}

/** Troca as cópias guardadas pelas versões atuais do catálogo (overall, foto, habilidade). */
export function refreshLineup(lineup: Jogadores, catalog: Catalog): Jogadores {
    const fresh = (slot: Slot): Slot => (isFilled(slot) ? (catalog.byId.get(slot.id) ?? slot) : slot);
    return {
        gol: fresh(lineup.gol),
        ca: fresh(lineup.ca),
        zag: lineup.zag.map(fresh),
        mc: lineup.mc.map(fresh),
        p: lineup.p.map(fresh),
    };
}

/** Tira o jogador de todas as vagas em que estiver. */
export function removePlayerFromLineup(raw: unknown, playerId: string): Jogadores {
    const lineup = normalizeLineup(raw);
    const clear = (slot: Slot): Slot => (isFilled(slot) && slot.id === playerId ? VAGA_VAZIA : slot);
    return {
        gol: clear(lineup.gol),
        ca: clear(lineup.ca),
        zag: lineup.zag.map(clear),
        mc: lineup.mc.map(clear),
        p: lineup.p.map(clear),
    };
}

export function skillOf(player: Player): number {
    const value = Number(player.habilidade);
    return Number.isFinite(value) ? value : 0;
}

export function totalSkill(lineup: Jogadores): number {
    return lineupPlayers(lineup).reduce((sum, player) => sum + skillOf(player), 0);
}

/**
 * Uma escalação só está completa com os 11 jogadores. O tamanho dos arrays é
 * verificado porque um array vazio faria `.some()` devolver false e passar como
 * completa uma escalação sem zagueiros, meio-campos ou pontas.
 */
export function isFormationComplete(jogadores: unknown): boolean {
    if (typeof jogadores !== "object" || jogadores === null) return false;
    const escalacao = jogadores as Partial<Record<SlotKey, unknown>>;
    const arrayCompleta = (slots: unknown, tamanho: number) => Array.isArray(slots) && slots.length === tamanho && slots.every(isFilled);
    return (
        isFilled(escalacao.gol) &&
        isFilled(escalacao.ca) &&
        arrayCompleta(escalacao.zag, TAMANHOS.zag) &&
        arrayCompleta(escalacao.mc, TAMANHOS.mc) &&
        arrayCompleta(escalacao.p, TAMANHOS.p)
    );
}

/** Nomes das vagas ainda vazias, para mensagens de /match. */
export function emptySlotLabels(jogadores: unknown): string[] {
    if (typeof jogadores !== "object" || jogadores === null) return ["escalação"];
    const lineup = normalizeLineup(jogadores);
    return lineupEntries(lineup)
        .filter(({ slot }) => !isFilled(slot))
        .map(({ def }) => def.label);
}

/**
 * Jogadores do elenco que podem entrar na vaga: mesma posição e ainda não
 * escalados. Ordena por overall, desempata por habilidade e depois por nome.
 */
export function slotCandidates(owned: Player[], lineup: Jogadores, def: PositionDef): Player[] {
    return owned
        .filter((player) => player.pos === def.pos && !lineupHasPlayer(lineup, player.id))
        .sort((a, b) => Number(b.overall) - Number(a.overall) || skillOf(b) - skillOf(a) || a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * Escala automaticamente os jogadores de maior habilidade em cada posição,
 * sem repetir cartas. Vagas sem candidato ficam vazias.
 */
export function autoLineup(players: Player[]): Jogadores {
    let lineup = createEmptyJogadores();
    const used = new Set<string>();
    const ranked = [...players].sort((a, b) => skillOf(b) - skillOf(a) || Number(b.overall) - Number(a.overall));
    for (const def of POSITIONS) {
        const candidate = ranked.find((player) => player.pos === def.pos && !used.has(player.id));
        if (!candidate) continue;
        used.add(candidate.id);
        lineup = setSlot(lineup, def, candidate);
    }
    return lineup;
}
