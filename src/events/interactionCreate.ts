import { Interaction } from "discord.js";
import DreemyClient from "../client";
import { handleRegisterButton, handleRegisterModal } from "../components/registerComponents";
import { FICHA_LOOK_BUTTON, FICHA_LOOK_MODAL, handleFichaLookButton, handleFichaLookModal } from "../rp/sheetLook";
import { COMMAND_COOLDOWNS_MS } from "../config/economy";
import { isUserBlacklisted } from "../security/authorization";
import { consumeCooldown } from "../security/rateLimit";
import { MESSAGES, replyError } from "../ui/theme";

export default class InteractionCreateEvent {
    constructor(private readonly client: DreemyClient) {}

    async execute(interaction: Interaction): Promise<void> {
        if (interaction.isAutocomplete()) {
            const command = this.client.slash_commands.get(interaction.commandName);
            try {
                await command?.handleAutocomplete?.(this.client, interaction);
            } catch (error) {
                console.error(`Erro no autocomplete de /${interaction.commandName}:`, error);
                if (!interaction.responded) await interaction.respond([]).catch(() => undefined);
            }
            return;
        }

        if (interaction.isChatInputCommand()) {
            if (await isUserBlacklisted(this.client, interaction.user.id)) {
                await replyError(interaction, MESSAGES.blacklisted);
                return;
            }

            const command = this.client.slash_commands.get(interaction.commandName);
            if (!command) {
                await replyError(interaction, "Este comando não está disponível.");
                return;
            }

            const cooldownMs = COMMAND_COOLDOWNS_MS[interaction.commandName];
            if (cooldownMs) {
                const remaining = consumeCooldown(interaction.commandName, interaction.user.id, cooldownMs);
                if (remaining > 0) {
                    await replyError(interaction, `Aguarde ${Math.ceil(remaining / 1000)}s para usar /${interaction.commandName} de novo.`);
                    return;
                }
            }

            try {
                await command.handleExecution(this.client, interaction);
            } catch (error) {
                console.error(`Erro no comando /${interaction.commandName}:`, error);
                await replyError(interaction, "Ocorreu um erro ao executar este comando.").catch(() => undefined);
            }
            return;
        }

        if (interaction.isButton() && interaction.customId === "register:open") {
            await handleRegisterButton(this.client, interaction);
            return;
        }
        if (interaction.isButton() && interaction.customId === FICHA_LOOK_BUTTON) {
            await handleFichaLookButton(this.client, interaction);
            return;
        }
        if (interaction.isModalSubmit() && interaction.customId === "register:modal") {
            await handleRegisterModal(this.client, interaction);
            return;
        }
        if (interaction.isModalSubmit() && interaction.customId === FICHA_LOOK_MODAL) {
            await handleFichaLookModal(this.client, interaction);
        }
    }
}
