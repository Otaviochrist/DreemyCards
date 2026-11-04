import type { CompetitionFormat } from "../competitions/config";

/** Acrescente aqui os campeonatos que a staff pode criar. */
export const COMPETITION_TEMPLATES: readonly {
    id: string;
    name: string;
    description: string;
    format: CompetitionFormat;
    preset?: "brasileirao" | "preseason";
}[] = [
    {
        id: "brasileirao",
        name: "Brasileirão",
        description: "20 clubes brasileiros · pontos corridos · turno e returno",
        format: "league",
        preset: "brasileirao",
    },
    {
        id: "preseason",
        name: "Pré-temporada",
        description: "Clubes da Série A · liga, mata-mata ou grupos e mata-mata",
        format: "league",
        preset: "preseason",
    },
];

export function competitionSeasons(now = new Date()): string[] {
    const year = Number(new Intl.DateTimeFormat("pt-BR", { year: "numeric", timeZone: "America/Sao_Paulo" }).format(now));
    return [year, year + 1, year + 2].map(String);
}

export function competitionTemplateData(model: string, season: string, channelId: string) {
    const template = COMPETITION_TEMPLATES.find((entry) => entry.id === model);
    if (!template) throw new Error("Escolha uma competição cadastrada no código. Reabra Criar competição.");
    if (!competitionSeasons().includes(season)) throw new Error("Escolha uma temporada disponível. Reabra Criar competição.");
    return { name: template.name, format: template.format, preset: template.preset, season, channelId };
}
