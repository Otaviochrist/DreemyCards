/**
 * Duas escalações completas de teste (1 gk, 4 zag, 3 mc, 2 p, 1 ca cada).
 * As habilidades são uniformes dentro de cada time para a chance de gol por
 * habilidade ficar previsível: total 858 (time A) contra 770 (time B).
 */

export type TestPlayer = {
    id: string;
    nome: string;
    pos: "gk" | "zag" | "mc" | "p" | "ca";
    overall: number;
    habilidade: number;
    raridade: "bronze" | "prata" | "ouro" | "especial" | "secreto";
    pais: string;
    foto_card: string;
};

export const RARIDADES = ["bronze", "prata", "ouro", "especial", "secreto"] as const;

const POSICOES: Array<TestPlayer["pos"]> = [
    "gk",
    "zag",
    "zag",
    "zag",
    "zag",
    "mc",
    "mc",
    "mc",
    "p",
    "p",
    "ca",
];

// Espalhadas pelos 11 jogadores para nenhuma categoria do catálogo ficar vazia.
const RARIDADES_POR_VAGA: Array<TestPlayer["raridade"]> = [
    "bronze",
    "prata",
    "ouro",
    "especial",
    "secreto",
    "bronze",
    "prata",
    "ouro",
    "especial",
    "secreto",
    "ouro",
];

function fotoCard(nome: string): string {
    return `https://placehold.co/400x560/1a1a2e/ffffff/png?text=${encodeURIComponent(nome)}`;
}

function buildSquad(
    prefixoId: string,
    nomes: string[],
    habilidade: number,
    pais: string,
): TestPlayer[] {
    if (nomes.length !== POSICOES.length) {
        throw new Error(`A escalação ${prefixoId} precisa de ${POSICOES.length} nomes.`);
    }
    return nomes.map((nome, index) => ({
        id: `${prefixoId}-${String(index + 1).padStart(2, "0")}`,
        nome,
        pos: POSICOES[index],
        overall: habilidade,
        habilidade,
        raridade: RARIDADES_POR_VAGA[index],
        pais,
        foto_card: fotoCard(nome),
    }));
}

export const squadA = buildSquad(
    "TEST-A",
    [
        "Alvaro Testa",
        "Bruno Testa",
        "Caio Testa",
        "Diego Testa",
        "Elias Testa",
        "Fabio Testa",
        "Gil Testa",
        "Hugo Testa",
        "Ivo Testa",
        "Joao Testa",
        "Kaio Testa",
    ],
    78,
    "Portugal",
);

export const squadB = buildSquad(
    "TEST-B",
    [
        "Lauro Prova",
        "Marco Prova",
        "Nuno Prova",
        "Otavio Prova",
        "Paulo Prova",
        "Quim Prova",
        "Rui Prova",
        "Sergio Prova",
        "Tiago Prova",
        "Uriel Prova",
        "Vasco Prova",
    ],
    70,
    "Brasil",
);

export const allTestPlayers: TestPlayer[] = [...squadA, ...squadB];

/** Monta o campo `jogadores` no mesmo formato que o /position grava (cópias inteiras). */
export function buildJogadores(squad: TestPlayer[]) {
    const byPos = (pos: TestPlayer["pos"]) => squad.filter((player) => player.pos === pos);
    const zag = byPos("zag");
    const mc = byPos("mc");
    const p = byPos("p");
    const [gol] = byPos("gk");
    const [ca] = byPos("ca");
    if (!gol || !ca || zag.length !== 4 || mc.length !== 3 || p.length !== 2) {
        throw new Error("Escalação de teste incompleta.");
    }
    return { gol, zag, mc, p, ca };
}
