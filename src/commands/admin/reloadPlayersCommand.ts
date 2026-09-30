import { ChatInputCommandInteraction, MessageFlags, PermissionFlagsBits } from "discord.js";
import { cards2client } from "../../controllers/playersManager";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { audit } from "../../security/audit";
import { isAdminInteraction } from "../../security/authorization";
import { denyText, okText } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("reloadplayers", "Recarregar os jogadores do DreemyCards.", [PermissionFlagsBits.Administrator]);
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        if (!isAdminInteraction(interaction)) {
            return interaction.editReply({ content: denyText("Você não tem permissão para usar este comando neste servidor.") });
        }
        try {
            await cards2client(client);
            await audit(client, { actorId: interaction.user.id, action: "catalog.reload", details: { total: client.catalog.all.length } });
            return interaction.editReply({ content: okText(`Catálogo recarregado: ${client.catalog.all.length} jogadores.`) });
        } catch (error) {
            console.error("[reloadplayers] falha ao recarregar:", error);
            return interaction.editReply({
                content: denyText("Não foi possível recarregar os jogadores agora. Tente novamente mais tarde."),
            });
        }
    }
}
