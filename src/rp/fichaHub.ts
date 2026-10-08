export type FichaHubAction = "criar" | "ver" | "treinar" | "redistribuir";

export const FICHA_HUB_OPTIONS: {
    value: FichaHubAction;
    label: string;
    description: string;
    needsSheet: boolean;
}[] = [
    { value: "criar", label: "Criar ficha", description: "Posição, habilidade e estrelas", needsSheet: false },
    { value: "ver", label: "Ver ficha", description: "Atributos, treinos e visual", needsSheet: true },
    { value: "treinar", label: "Treinar", description: "Gastar 1 XP num atributo", needsSheet: true },
    { value: "redistribuir", label: "Redistribuir", description: "Zerar treinos (1ª vez grátis)", needsSheet: true },
];

/** Ficha resetada pede que o jogador escolha novamente posição e habilidade. */
export function fichaHubChoices(hasSheet: boolean, needsSetup = false) {
    return FICHA_HUB_OPTIONS.filter((option) => {
        if (option.value === "criar") return !hasSheet || needsSetup;
        if (option.value === "ver") return hasSheet && !needsSetup;
        return hasSheet && !needsSetup;
    }).map((option) =>
        option.value === "criar" && needsSetup
            ? { ...option, label: "Configurar ficha", description: "Escolher posição e habilidade" }
            : option,
    );
}
