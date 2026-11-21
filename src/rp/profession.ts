/** Profissão escolhida no cadastro da `/ficha`. Jogador é deduzido da ficha; Influencer tem tabela própria. */
export type Profession = "jogador" | "influencer";

export const PROFESSIONS: readonly { value: Profession; label: string; description: string }[] = [
    { value: "jogador", label: "Jogador", description: "Posição, habilidade, Promessa e estrelas de fintas" },
    { value: "influencer", label: "Influencer", description: "Nome, gênero e nacionalidade" },
];

export function parseProfession(value: unknown): Profession | undefined {
    return PROFESSIONS.find((profession) => profession.value === value)?.value;
}

/** A ficha vem na frente: os dois registros ao mesmo tempo seriam um estado inválido. */
export function memberProfession(state: { hasSheet: boolean; hasInfluencer: boolean }): Profession | null {
    if (state.hasSheet) return "jogador";
    return state.hasInfluencer ? "influencer" : null;
}
