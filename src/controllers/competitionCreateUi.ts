import {
    ChannelSelectMenuBuilder,
    ChannelType,
    LabelBuilder,
    ModalBuilder,
    StringSelectMenuBuilder,
    type ModalSubmitInteraction,
} from "discord.js";
import { COMPETITION_TEMPLATES, competitionSeasons, competitionTemplateData } from "../config/competitionTemplates";

export function competitionCreateModal(customId: string): ModalBuilder {
    return new ModalBuilder()
        .setCustomId(customId)
        .setTitle("Criar competição")
        .addLabelComponents(
            new LabelBuilder().setLabel("Competição").setStringSelectMenuComponent(
                new StringSelectMenuBuilder()
                    .setCustomId("modelo")
                    .setPlaceholder("Escolha a competição")
                    .setMinValues(1)
                    .setMaxValues(1)
                    .setRequired(true)
                    .addOptions(COMPETITION_TEMPLATES.map((t) => ({ label: t.name, value: t.id, description: t.description }))),
            ),
            new LabelBuilder().setLabel("Temporada/edição").setStringSelectMenuComponent(
                new StringSelectMenuBuilder()
                    .setCustomId("temporada")
                    .setPlaceholder("Escolha a temporada")
                    .setMinValues(1)
                    .setMaxValues(1)
                    .setRequired(true)
                    .addOptions(competitionSeasons().map((year) => ({ label: year, value: year }))),
            ),
            new LabelBuilder()
                .setLabel("Canal de jogos e tabela")
                .setChannelSelectMenuComponent(
                    new ChannelSelectMenuBuilder()
                        .setCustomId("canal")
                        .setPlaceholder("Escolha o canal")
                        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                        .setMinValues(1)
                        .setMaxValues(1)
                        .setRequired(true),
                ),
        );
}

export function competitionCreateValues(interaction: ModalSubmitInteraction) {
    const model = interaction.fields.getStringSelectValues("modelo")[0];
    const season = interaction.fields.getStringSelectValues("temporada")[0];
    const channels = interaction.fields.getSelectedChannels("canal", true, [ChannelType.GuildText, ChannelType.GuildAnnouncement]);
    if (!model || !season || channels.size !== 1) throw new Error("Escolha competição, temporada e canal.");
    const channelId = channels.first()!.id;
    competitionTemplateData(model, season, channelId);
    return { modelo: model, temporada: season, canal: channelId };
}
