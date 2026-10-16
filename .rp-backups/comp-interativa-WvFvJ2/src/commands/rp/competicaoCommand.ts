import type { ChatInputCommandInteraction } from "discord.js";
import type DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { openCompetitionPanel } from "../../competitions/playerPanel";

export default class extends Command {
    constructor() {
        super("competicao", "Painel público: classificação, jogos, escalação, vagas e pênaltis.");
    }
    buildCommand() {
        this.guildOnly();
    }
    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        return openCompetitionPanel(client, interaction);
    }
}
