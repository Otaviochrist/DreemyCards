import {
    ActionRowBuilder,
    ChatInputCommandInteraction,
    SelectMenuInteraction,
    StringSelectMenuBuilder,
    User,
} from "discord.js";
import { randomUUID } from "crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { SelectMenuCollector } from "../../controllers/collectorController";
import { HELP_PAGES, helpEmbed, helpMenuOptions, type HelpPage } from "../../controllers/helpUi";

export default class extends Command {
    constructor() {
        super("help", "Ajuda do DreemyCards.", ["SendMessages"]);
    }

    buildCommand() {
        this.builder.setDMPermission(false);
    }

    menuRow(customId: string, page: HelpPage = "inicio") {
        return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(customId)
                .setPlaceholder("Menu")
                .addOptions(helpMenuOptions(page)),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const mention = `<@${interaction.user.id}>`;
        const customId = randomUUID();
        const message = await interaction.reply({
            embeds: [helpEmbed(mention, "inicio")],
            components: [this.menuRow(customId, "inicio")],
            ephemeral: true,
            fetchReply: true,
        });

        const collector = new SelectMenuCollector(message, client);
        collector.createCollector(
            interaction.user.id,
            async (_user: User, select: SelectMenuInteraction) => {
                const page = select.values[0] as HelpPage;
                if (!(page in HELP_PAGES)) return;
                await interaction.editReply({
                    embeds: [helpEmbed(mention, page)],
                    components: [this.menuRow(customId, page)],
                });
            },
            { multiple: true, time: 120_000 },
        );
    }
}
