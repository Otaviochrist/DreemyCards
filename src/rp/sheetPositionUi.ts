import path from "node:path";
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } from "discord.js";
import { RP_POSITIONS, RP_POSITION_LABEL, RP_SKILLS, SELECTABLE_SKILL_IDS, skillCaption, type RpPosition } from "../config/rp";
import { FICHA_SKILLS_FILE, POSITION_BANNER_FILE, POSITION_EMBED_COLOR, POSITION_EMOJI } from "./sheetBanners";
import type { confirmRow } from "./sheetTrainingUi";

const POSITION_DESCRIPTIONS: Record<RpPosition, string> = {
    gk: "O goleiro é a última linha de defesa. Protege o gol contra finalizações e ajuda a iniciar as jogadas com passes e lançamentos.",
    zag: "O zagueiro atua na defesa, marca os atacantes e tenta recuperar a bola com desarmes e disputas pelo alto.",
    mc: "O meio-campo conecta defesa e ataque. Ajuda a equipe com passes, domínio e condução da bola.",
    p: "O ponta joga pelos lados do campo, avança com velocidade e drible para criar oportunidades de ataque.",
    ca: "O centro-avante joga na frente dos meio-campistas e defensores. Busca espaços na defesa adversária e finaliza as jogadas para marcar gols.",
};

const POSITION_ADVANTAGE_LABEL: Record<RpPosition, string> = {
    gk: "defesa de goleiro",
    zag: "desarme",
    mc: "passe",
    p: "drible",
    ca: "chute normal e colocado",
};

export function positionPreviewEmbed(position: RpPosition, index: number): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(
            `${POSITION_EMOJI[position]} × • ❝ㅤㅤ __\`Posição - ${RP_POSITION_LABEL[position]} ${POSITION_EMOJI[position]}.\`__ㅤㅤ ❞ • × ${POSITION_EMOJI[position]}`,
        )
        .setColor(POSITION_EMBED_COLOR[position])
        .setImage(`attachment://${POSITION_BANNER_FILE[position]}`)
        .setDescription(
            `> _・╰─► ⊹₊ \`🏅\`˚‧ ${POSITION_DESCRIPTIONS[position]}_\n\n> _・╰─► ⊹₊ \`🏅\`˚‧ **Vantagem inicial:** +1 no dado de **${POSITION_ADVANTAGE_LABEL[position]}** (d12 → d13). Esse atributo já conta como 1 dos 3 espaços de treino._`,
        )
        .setFooter({
            text: `Posição ${index + 1}/${RP_POSITIONS.length} · fixa após concluir a ficha`,
        });
}

export function positionPreviewButtons(
    previousId: string,
    confirmId: string,
    nextId: string,
    index: number,
): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(previousId)
            .setLabel("<")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(index === 0),
        new ButtonBuilder().setCustomId(confirmId).setLabel("Confirmar escolha").setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(nextId)
            .setLabel(">")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(index === RP_POSITIONS.length - 1),
    );
}

export function createSkillSelect(customId: string): ActionRowBuilder<StringSelectMenuBuilder> {
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder("Escolher habilidade")
            .addOptions(
                SELECTABLE_SKILL_IDS.slice(0, 25).map((id) => ({
                    label: RP_SKILLS[id].name.slice(0, 100),
                    value: id,
                    description: skillCaption(id).slice(0, 100),
                })),
            ),
    );
}

export function createSkillStepEmbed(): EmbedBuilder {
    const skills = SELECTABLE_SKILL_IDS.map((id) => {
        const { name } = RP_SKILLS[id];
        const effect = skillCaption(id).replace(`${name} · `, "");
        return `> _➤ **${name}** ⸺ ${effect}_`;
    });
    return new EmbedBuilder()
        .setTitle("_〟◜﹕Habilidades comuns ₍ 電 ₎._")
        .setColor(0x40536f)
        .setImage(`attachment://${FICHA_SKILLS_FILE}`)
        .setDescription(
            `${skills.join("\n")}\n\n*A vantagem da posição já ocupa 1 dos 3 espaços de treino. Escolha uma habilidade no menu abaixo.*`,
        );
}

export function creationRollPayload(kind: "promise" | "fintas", description: string, components: ReturnType<typeof confirmRow>[]) {
    const title = kind === "promise" ? "Sorteio de Promessa" : "Rolagem de Fintas";
    const filename = kind === "promise" ? "ficha-promise.png" : "ficha-fintas.png";
    return {
        content: "",
        embeds: [
            new EmbedBuilder()
                .setTitle(`_〟◜﹕${title} ₍ 電 ₎._`)
                .setColor(0x40536f)
                .setDescription(description)
                .setImage(`attachment://${filename}`),
        ],
        components,
        files: [new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", filename), { name: filename })],
        attachments: [],
    };
}
