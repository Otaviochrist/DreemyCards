import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";

export default class extends Command {
    constructor() {
        super("teste", "Retorna apenas a letra a.");
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        await interaction.reply("a");
    }
}
