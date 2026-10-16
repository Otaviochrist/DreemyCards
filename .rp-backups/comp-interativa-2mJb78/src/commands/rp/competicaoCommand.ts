import { MessageFlags, type ChatInputCommandInteraction } from "discord.js";
import { randomUUID } from "node:crypto";
import type DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectSelect } from "../../controllers/collectorController";
import {
    competitionHelpBanner,
    competitionHelpEmbed,
    competitionHelpMenu,
    isCompetitionHelpPage,
    COMPETITION_PANEL_MS,
} from "../../controllers/competitionHelpUi";

export default class extends Command {
    constructor() {
        super("competicao", "Painel dos jogadores: tabela, jogos, escalação, vagas e pênaltis.");
    }
    buildCommand() {
        this.guildOnly();
    }
    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const mention = `<@${interaction.user.id}>`;
        const customId = `competicao:help:${randomUUID()}`;
        const response = await interaction.reply({
            embeds: [competitionHelpEmbed(mention)],
            files: [competitionHelpBanner()],
            components: [competitionHelpMenu(customId)],
            flags: MessageFlags.Ephemeral,
            allowedMentions: { parse: [] },
            withResponse: true,
        });
        const message = response.resource?.message;
        if (!message) return;
        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [customId],
            time: COMPETITION_PANEL_MS,
            multiple: true,
            onCollect: async (select) => {
                const page = select.values[0];
                if (!isCompetitionHelpPage(page)) return;
                await select.editReply({
                    embeds: [competitionHelpEmbed(mention, page)],
                    components: [competitionHelpMenu(customId, page)],
                    allowedMentions: { parse: [] },
                });
            },
            onEnd: async () => {
                await message.edit({ components: [] }).catch(() => undefined);
            },
        });
    }
}
