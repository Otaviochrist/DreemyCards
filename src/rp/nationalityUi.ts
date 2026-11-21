import { randomUUID } from "node:crypto";
import path from "node:path";
import { ActionRowBuilder, AttachmentBuilder, EmbedBuilder, StringSelectMenuBuilder } from "discord.js";
import { nationalityLabel, type Nationality } from "../config/nationalities";

const NATIONALITY_BANNER_FILE = "ficha-nationality.png";

const CONTINENTS = [
    { label: "África", codes: ["CD", "CI", "CV", "EG", "GH", "MA", "SN", "ZA"] },
    { label: "América", codes: ["AR", "BR", "CA", "CL", "CO", "EC", "MX", "PE", "US", "UY"] },
    { label: "Ásia", codes: ["IR", "JP", "KR", "QA", "SA"] },
    { label: "Europa", codes: ["AT", "BA", "BE", "CH", "DE", "ES", "FR", "HR", "IT", "NL", "NO", "PT", "RU", "SE", "GB-ENG", "GB-SCT"] },
    { label: "Oceania", codes: ["AU"] },
] as const satisfies readonly { label: string; codes: readonly Nationality["code"][] }[];

export function nationalityMenuIds(): string[] {
    return CONTINENTS.map(() => randomUUID());
}

export function nationalityPayload(ids: readonly string[], available: readonly Nationality[], error?: string) {
    const components = CONTINENTS.flatMap(({ label, codes }, index) => {
        const options = available
            .filter((country) => codes.some((code) => code === country.code))
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
            .map((country) => ({ label: nationalityLabel(country), value: country.code }));
        if (!options.length) return [];
        return [
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder().setCustomId(ids[index]).setPlaceholder(label).addOptions(options),
            ),
        ];
    });
    const description =
        error ??
        (components.length
            ? "Escolha uma seleção disponível no menu do continente. Sua nacionalidade será permanente."
            : "Todas as seleções estão lotadas. Abra `/ficha` novamente quando houver vagas.");

    return {
        embeds: [
            new EmbedBuilder()
                .setColor(0x304625)
                .setTitle("_〟◜﹕Escolha sua nacionalidade._")
                .setDescription(`> _➤ ${description}_`)
                .setImage(`attachment://${NATIONALITY_BANNER_FILE}`),
        ],
        components,
        files: [
            new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", NATIONALITY_BANNER_FILE), {
                name: NATIONALITY_BANNER_FILE,
            }),
        ],
        attachments: [],
    };
}
