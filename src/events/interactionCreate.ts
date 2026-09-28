import { Interaction, MessageFlags } from "discord.js";
import DreemyClient from "../client";
import { handleRegisterButton, handleRegisterModal } from "../components/registerComponents";
import { isUserBlacklisted } from "../security/authorization";

export default class InteractionCreateEvent {
    constructor(private readonly client: DreemyClient) {}

    async execute(interaction: Interaction): Promise<void> {
        if (interaction.isChatInputCommand()) {
            const user = await this.client.prisma.dreemycards_users.findUnique({
                where: { id: interaction.user.id },
                select: { blacklist: true },
            });
            if (user?.blacklist) {
                await interaction.reply({
                    content: "Você está impedido de utilizar este bot.",
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            const command = this.client.slash_commands.get(interaction.commandName);
            if (!command) {
                await interaction.reply({
                    content: "Este comando não está disponível.",
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            try {
                await command.handleExecution(this.client, interaction);
            } catch (error) {
                console.error(`Erro no comando /${interaction.commandName}:`, error);
                const response = { content: "Ocorreu um erro ao executar este comando.", flags: MessageFlags.Ephemeral as const };
                if (interaction.replied || interaction.deferred) await interaction.followUp(response);
                else await interaction.reply(response);
            }
            return;
        }

        if (interaction.isButton() && interaction.customId === "register:open") {
            if (await isUserBlacklisted(this.client, interaction.user.id)) {
                await interaction.reply({
                    content: "Você está impedido de utilizar este bot.",
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            await handleRegisterButton(this.client, interaction);
            return;
        }
        if (interaction.isModalSubmit() && interaction.customId === "register:modal") {
            await handleRegisterModal(this.client, interaction);
        }
    }
}
