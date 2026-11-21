import { MessageFlags, ModalSubmitInteraction, StringSelectMenuInteraction } from "discord.js";
import DreemyClient from "../client";
import { isAdminInteraction } from "../security/authorization";
import { MESSAGES, denyText, okText } from "../ui/theme";
import { showCompetitionAdminMenu } from "./competitionAdminPanel";
import { cards2client } from "./playersManager";
import { listRoleIds } from "./countryRoles";
import { audit } from "../security/audit";
import { ADMIN_ACTIONS, ADMIN_MODAL_PREFIX, adminModalFor, type AdminAction } from "./adminUi";
import { isTechnicalError } from "../functions/userError";
import type { AdminModalContext, AdminModalHandler } from "./adminModalContext";
import { handleDestructiveModal } from "./adminDestructiveModal";
import { ECONOMY_MODALS } from "./adminEconomyModals";
import { SHEET_MODALS } from "./adminSheetModals";
import { MATCH_MODALS } from "./adminMatchModals";
import { USER_MODALS } from "./adminUserModals";
import { COMPETITION_MODALS } from "./adminCompetitionModals";

/** Os botões de confirmação ficaram em `adminButtons.ts`; o ponto de importação continua este arquivo. */
export { handleAdminButton } from "./adminButtons";

const DENIED = "Você não tem permissão para usar este painel neste servidor.";

/** Ações de modal por domínio (`admin*Modals.ts`); as destrutivas pedem confirmação antes (`adminDestructiveModal.ts`). */
const MODAL_HANDLERS = new Map<string, AdminModalHandler>(
    [ECONOMY_MODALS, SHEET_MODALS, MATCH_MODALS, USER_MODALS, COMPETITION_MODALS].flatMap((group) => Object.entries(group)),
);

/** Seleção de ação no painel /admin: abre o modal da ação ou executa direto. */
export async function handleAdminSelect(client: DreemyClient, interaction: StringSelectMenuInteraction): Promise<void> {
    if (!isAdminInteraction(interaction)) {
        await interaction.reply({ content: denyText(DENIED), flags: MessageFlags.Ephemeral });
        return;
    }
    const action = interaction.values[0] as AdminAction;
    if (!(action in ADMIN_ACTIONS)) {
        await interaction.reply({ content: denyText("Ação inválida."), flags: MessageFlags.Ephemeral });
        return;
    }
    const modal = adminModalFor(action);
    if (modal) {
        await interaction.showModal(modal);
        return;
    }
    if (action === "competicao_gerenciar") {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await showCompetitionAdminMenu(client, interaction);

        return;
    }
    if (action === "cargos_ids" || action === "cargos_paises_ids") {
        await listRoleIds(interaction, action === "cargos_paises_ids");
        return;
    }
    // catalogo_recarregar: sem input, executa na hora.
    try {
        await cards2client(client);
        await audit(client, { actorId: interaction.user.id, action: "catalog.reload", details: { total: client.catalog.all.length } });
        await interaction.reply({
            content: okText(`Catálogo recarregado: ${client.catalog.all.length} jogadores.`),
            flags: MessageFlags.Ephemeral,
        });
    } catch (error) {
        console.error("[admin] falha ao recarregar catálogo:", error);
        await interaction.reply({
            content: denyText("Não foi possível recarregar os jogadores agora. Tente novamente mais tarde."),
            flags: MessageFlags.Ephemeral,
        });
    }
}

/** Envio dos modais do painel /admin. */
export async function handleAdminModal(client: DreemyClient, interaction: ModalSubmitInteraction): Promise<void> {
    if (!isAdminInteraction(interaction)) {
        await interaction.reply({ content: denyText(DENIED), flags: MessageFlags.Ephemeral });
        return;
    }
    const action = interaction.customId.slice(ADMIN_MODAL_PREFIX.length);

    try {
        if (await handleDestructiveModal(client, interaction, action)) return;

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const context: AdminModalContext = {
            client,
            interaction,
            actorId: interaction.user.id,
            field: (id) => interaction.fields.getTextInputValue(id).trim(),
            done: async (message) => {
                await interaction.editReply({ content: okText(message) });
            },
            fail: async (message) => {
                await interaction.editReply({ content: denyText(message) });
            },
        };
        const run = MODAL_HANDLERS.get(action);
        if (!run) return context.fail("Ação desconhecida.");
        await run(context);
    } catch (error) {
        console.error(`[admin] falha em ${action}:`, error);
        const payload = { content: denyText(isTechnicalError(error) ? MESSAGES.generic : (error as Error).message) };
        if (interaction.deferred || interaction.replied) await interaction.editReply(payload);
        else await interaction.reply(payload);
    }
}
