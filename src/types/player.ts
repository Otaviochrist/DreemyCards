export const RARIDADES = ["bronze", "prata", "ouro", "especial", "secreto"] as const;
export type Raridade = (typeof RARIDADES)[number];

export type Posicao = "gk" | "zag" | "mc" | "p" | "ca";

/** Carta do catálogo (`dreemycards_players.all_players`). Números podem vir como string de dados antigos. */
export type Player = {
    id: string;
    nome: string;
    pos: Posicao;
    overall: number | string;
    habilidade: number | string;
    raridade: Raridade;
    pais: string;
    foto_card: string;
};

export type Catalog = {
    all: Player[];
    byRarity: Record<Raridade, Player[]>;
    byId: Map<string, Player>;
    byName: Map<string, Player>;
};

export function emptyCatalog(): Catalog {
    return {
        all: [],
        byRarity: { bronze: [], prata: [], ouro: [], especial: [], secreto: [] },
        byId: new Map(),
        byName: new Map(),
    };
}
