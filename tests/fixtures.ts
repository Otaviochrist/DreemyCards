import type { Player, Posicao, Raridade } from "../src/types/player";

let sequence = 0;

export function makePlayer(overrides: Partial<Player> = {}): Player {
    sequence += 1;
    return {
        id: `P${sequence}`,
        nome: `Jogador ${sequence}`,
        pos: "mc",
        overall: 75,
        habilidade: 70,
        raridade: "bronze",
        pais: "Brasil",
        foto_card: "",
        ...overrides,
    };
}

/** 11 jogadores, um por vaga (1 gk, 4 zag, 3 mc, 2 p, 1 ca). */
export function makeSquad(habilidade = 70, raridade: Raridade = "bronze"): Player[] {
    const positions: Posicao[] = ["gk", "zag", "zag", "zag", "zag", "mc", "mc", "mc", "p", "p", "ca"];
    return positions.map((pos) => makePlayer({ pos, habilidade, raridade }));
}
