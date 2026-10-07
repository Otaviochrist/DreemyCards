import { ChatInputCommandInteraction, MessageFlags, PermissionFlagsBits } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { handleAdminSelect } from "../../controllers/adminFlow";
import { ADMIN_PANEL_MS, ADMIN_SELECT, adminEmbed, adminMenuRow } from "../../controllers/adminUi";
import { collectSelect } from "../../controllers/collectorController";
import { isAdminInteraction } from "../../security/authorization";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("admin", "Painel da staff do DreemyCards.", [PermissionFlagsBits.Administrator]);
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        if (!isAdminInteraction(interaction)) {
            return replyError(interaction, "Você não tem permissão para usar este comando neste servidor.");
        }
        const response = await interaction.reply({
            embeds: [adminEmbed(`<@${interaction.user.id}>`)],
            components: [adminMenuRow()],
            flags: MessageFlags.Ephemeral,
            withResponse: true,
        });
        const message = response.resource?.message;
        if (!message) return;

        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ADMIN_SELECT],
            time: ADMIN_PANEL_MS,
            multiple: true,
            skipDefer: true,
            onCollect: (select) => handleAdminSelect(client, select),
            onEnd: async (_collected, reason) => {
                if (reason === "time") await message.edit({ components: [] }).catch(() => undefined);
            },
        });
    }
}
