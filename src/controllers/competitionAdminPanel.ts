import type { StringSelectMenuInteraction, ButtonInteraction, ModalSubmitInteraction } from "discord.js";
import { MessageFlags } from "discord.js";
import type DreemyClient from "../client";
import { isAdminInteraction } from "../security/authorization";
import { wizardHome } from "./competitionWizard";

export const COMPETITION_ADMIN_PREFIX = "admin:competition:";
export async function showCompetitionAdminMenu(client: DreemyClient, i: StringSelectMenuInteraction) {
    await i.editReply(await wizardHome(client, i.guildId!));
}
/** Mensagens antigas deixam de executar operações fora do fluxo guiado. */
export async function handleCompetitionAdminPanel(
    client: DreemyClient,
    i: StringSelectMenuInteraction | ButtonInteraction | ModalSubmitInteraction,
) {
    if (!isAdminInteraction(i)) {
        await i.reply({ content: "Acesso exclusivo da staff.", flags: MessageFlags.Ephemeral });
        return;
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    await i.editReply(await wizardHome(client, i.guildId!));
}
