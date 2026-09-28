import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChatInputCommandInteraction,
} from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";

export default class RegisterCommand extends Command {
    constructor() {
        super("register", "Inicia o registo da sua equipa.", ["SendMessages"]);
    }

    buildCommand(): void {
        this.builder.setDMPermission(false);
    }

    async handleExecution(
        _client: DreemyClient,
        interaction: ChatInputCommandInteraction,
    ): Promise<unknown> {
        const button = new ButtonBuilder()
            .setCustomId("register:open")
            .setLabel("Registar equipa")
            .setStyle(ButtonStyle.Primary);
        return interaction.reply({
            content: "Clique no botão para preencher os dados da sua equipa.",
            components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
            ephemeral: true,
        });
    }
}
