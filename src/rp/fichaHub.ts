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

/** Iniciante: só "Criar ficha". Com ficha: as outras ações (criar some). */
export function fichaHubChoices(hasSheet: boolean) {
    return FICHA_HUB_OPTIONS.filter((option) => (option.value === "criar" ? !hasSheet : hasSheet));
}
