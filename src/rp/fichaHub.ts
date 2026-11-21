export type FichaHubAction = "criar" | "ver" | "carreira" | "atribuir_treino" | "treinar" | "redistribuir";

export const FICHA_HUB_OPTIONS: {
    value: FichaHubAction;
    label: string;
    description: string;
    needsSheet: boolean;
}[] = [
    { value: "criar", label: "Criar ficha", description: "Posição, habilidade e estrelas", needsSheet: false },
    { value: "ver", label: "Ver ficha", description: "Atributos, treinos e visual", needsSheet: true },
    { value: "carreira", label: "Carreira", description: "Jogos, gols e estatísticas oficiais", needsSheet: true },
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
        return hasSheet && !needsSetup;
    }).map((option) =>
        option.value === "criar" && needsSetup
            ? { ...option, label: "Configurar ficha", description: "Escolher posição e habilidade" }
            : option,
    );
}

export type InfluencerHubAction = "ver_perfil" | "encerrar";

/** Influencer não treina nem tem carreira: só vê o perfil ou encerra o cadastro. */
export function influencerHubChoices(): { value: InfluencerHubAction; label: string; description: string }[] {
    return [
        { value: "ver_perfil", label: "Ver perfil", description: "Nome, gênero e nacionalidade" },
        { value: "encerrar", label: "Encerrar cadastro", description: "Apagar o perfil para escolher a profissão de novo" },
    ];
}

export function parseFichaHubAction(value: string): FichaHubAction | undefined {
    return FICHA_HUB_OPTIONS.find((option) => option.value === value)?.value;
}

export function parseInfluencerHubAction(value: string): InfluencerHubAction | undefined {
    return influencerHubChoices().find((option) => option.value === value)?.value;
}
