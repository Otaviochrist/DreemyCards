import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChatInputCommandInteraction, MessageFlags } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";

export default class RegisterCommand extends Command {
    constructor() {
        super("registrar", "Registre o seu time no DreemyCards.", ["SendMessages"]);
    }

    buildCommand(): void {
        this.guildOnly();
    }

    async handleExecution(_client: DreemyClient, interaction: ChatInputCommandInteraction): Promise<unknown> {
        const button = new ButtonBuilder().setCustomId("register:open").setLabel("Registrar time").setStyle(ButtonStyle.Primary);
        return interaction.reply({
            content: "Clique no botão para preencher os dados do seu time.",
            components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
            flags: MessageFlags.Ephemeral,
        });
    }
}
