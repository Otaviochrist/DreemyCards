import { ActionRowBuilder, ChatInputCommandInteraction, MessageFlags, StringSelectMenuBuilder } from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectSelect } from "../../controllers/collectorController";
import { HELP_PAGES, helpEmbed, helpMenuOptions, type HelpPage } from "../../controllers/helpUi";

export default class extends Command {
    constructor() {
        super("help", "Ajuda do DreemyCards.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly();
    }

    menuRow(customId: string, page: HelpPage) {
        return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder("Menu").addOptions(helpMenuOptions(page)),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const mention = `<@${interaction.user.id}>`;
        const customId = randomUUID();
        const response = await interaction.reply({
            embeds: [helpEmbed(mention, "inicio")],
            components: [this.menuRow(customId, "inicio")],
            flags: MessageFlags.Ephemeral,
            withResponse: true,
        });
        const message = response.resource?.message;
        if (!message) return;

        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            time: 120_000,
            multiple: true,
            onCollect: async (select) => {
                const page = select.values[0] as HelpPage;
                if (!(page in HELP_PAGES)) return;
                await select.editReply({ embeds: [helpEmbed(mention, page)], components: [this.menuRow(customId, page)] });
            },
        });
    }
}
