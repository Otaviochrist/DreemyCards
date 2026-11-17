import { ButtonInteraction, ChatInputCommandInteraction, Interaction, MessageFlags } from "discord.js";
import type Command from "../controllers/commandStructure";
import { OVERVIEW_PREFIX } from "../rp/overviewUi";

/** Prefixos de botão que o router confirma com `deferUpdate` antes de qualquer consulta (opt-in, A05). */
const DEFERRABLE_BUTTON_PREFIXES: readonly string[] = [OVERVIEW_PREFIX];

/** Slash com `ack` declarado: confirma já, com a visibilidade escolhida pelo comando. */
export async function ackSlash(interaction: ChatInputCommandInteraction, command: Command | undefined): Promise<void> {
    if (!command?.ack || interaction.deferred || interaction.replied) return;
    await interaction.deferReply(command.ack.ephemeral ? { flags: MessageFlags.Ephemeral } : {});
}

/** Botão de prefixo adiável: confirma já, sem tocar no painel. */
export async function ackComponent(interaction: Interaction): Promise<void> {
    if (!interaction.isButton() || interaction.deferred || interaction.replied) return;
    if (!isDeferrableButton(interaction)) return;
    await interaction.deferUpdate();
}

function isDeferrableButton(interaction: ButtonInteraction): boolean {
    return DEFERRABLE_BUTTON_PREFIXES.some((prefix) => interaction.customId.startsWith(prefix));
}
