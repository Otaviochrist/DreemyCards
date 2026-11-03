export type FichaHubAction = "criar" | "ver" | "carreira" | "atribuir_treino" | "treinar" | "redistribuir";

export const FICHA_HUB_OPTIONS: {
    value: FichaHubAction;
    label: string;
    description: string;
    needsSheet: boolean;
}[] = [
    { value: "criar", label: "Criar ficha", description: "Posição, habilidade e estrelas", needsSheet: false },
    { value: "ver", label: "Ver ficha", description: "Atributos, treinos e visual", needsSheet: true },
    { value: "carreira", label: "Carreira", description: "Jogos, gols e estatísticas oficiais", needsSheet: false },
    { value: "atribuir_treino", label: "Atribuir treino", description: "Escolher um atributo para treinar", needsSheet: true },
    { value: "treinar", label: "Treinar", description: "XP aleatório ou desconforto; 5 XP aumentam um dado", needsSheet: true },
    {
        value: "redistribuir",
        label: "Redistribuir",
        description: "Escolher novamente os 3 atributos treináveis (1ª vez grátis)",
        needsSheet: true,
    },
];

/** Ficha resetada pede que o jogador escolha novamente posição e habilidade. */
export function fichaHubChoices(hasSheet: boolean, needsSetup = false) {
    return FICHA_HUB_OPTIONS.filter((option) => {
        if (option.value === "criar") return !hasSheet || needsSetup;
        if (option.value === "ver") return hasSheet && !needsSetup;
        if (option.value === "carreira") return true;
        return hasSheet && !needsSetup;
    }).map((option) =>
        option.value === "criar" && needsSetup
            ? { ...option, label: "Configurar ficha", description: "Escolher posição e habilidade" }
            : option,
    );
}
