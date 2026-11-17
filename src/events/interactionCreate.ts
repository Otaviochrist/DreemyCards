import { MatchParticipationError } from "../rp/participation";
import { chooseActor, handleActorSelection } from "../rp/actorSelection";
import { handleOverview, OVERVIEW_PREFIX } from "../rp/overviewUi";
import { handleNarration } from "../rp/narrationUi";
import { WIZARD_PREFIX, handleCompetitionWizard } from "../controllers/competitionWizard";
import { handlePlayerCompetitionPanel, PLAYER_PANEL_PREFIX } from "../competitions/playerPanel";
import { announceRpRoll, handleRpRoll, RP_ROLL_PREFIX } from "../rp/rollFlow";
import { COMPETITION_ADMIN_PREFIX, handleCompetitionAdminPanel } from "../controllers/competitionAdminPanel";
import { Interaction, MessageFlags } from "discord.js";
import DreemyClient from "../client";
import { handleRegisterButton, handleRegisterModal } from "../components/registerComponents";
import { MONEY_LOOK_BUTTON, MONEY_LOOK_MODAL, handleMoneyLookButton, handleMoneyLookModal } from "../controllers/moneyUi";
import { FICHA_LOOK_BUTTON, FICHA_LOOK_MODAL, handleFichaLookButton, handleFichaLookModal } from "../rp/sheetLook";
import { COMMAND_COOLDOWNS_MS } from "../config/economy";
import { handleAdminButton, handleAdminModal } from "../controllers/adminFlow";
import { ADMIN_MODAL_PREFIX } from "../controllers/adminUi";
import { ackComponent, ackSlash } from "../controllers/interactionAck";
import { isUserBlacklisted } from "../security/authorization";
import { checkRateLimit } from "../security/rateLimit.redis";
import { MESSAGES, denyText, replyError } from "../ui/theme";
import { handleStreetComponent } from "../commands/rp/amistosoCommand";
import { COMPETITION_PREFIX, handleCompetitionButton } from "../competitions/ui";
import { handleClubOffer } from "../controllers/clubOfferFlow";
import { CLUB_OFFER_PREFIX } from "../rp/clubOfferUi";

function isExpiredInteractionError(error: unknown): boolean {
    return error instanceof Error && "code" in error && (error as { code?: number }).code === 10062;
}

/**
 * Envia um aviso privado de erro respeitando o estado da interação.
 * Em componentes/modais, após `deferUpdate`/`reply` o aviso vai por `followUp` efêmero, para não
 * sobrescrever a mensagem pública do painel. Em slash commands mantém `replyError` (edita o reply adiado).
 */
async function safeReplyError(interaction: Interaction, message: string): Promise<void> {
    if (!interaction.isRepliable()) return;
    try {
        if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
            const payload = { content: denyText(message), embeds: [], components: [], flags: MessageFlags.Ephemeral } as const;
            if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
            else await interaction.reply(payload);
            return;
        }
        await replyError(interaction, message);
    } catch (error) {
        if (!isExpiredInteractionError(error)) console.error("Erro ao enviar resposta de erro:", error);
    }
}

/** Identificação curta da interação para os logs de diagnóstico. */
function describe(interaction: Interaction): Record<string, unknown> {
    const customId = "customId" in interaction ? interaction.customId : undefined;
    return {
        type: interaction.type,
        customId,
        userId: interaction.user.id,
        guildId: interaction.guildId,
        channelId: interaction.channelId,
    };
}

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
            try {
                const command = this.client.slash_commands.get(interaction.commandName);
                await ackSlash(interaction, command);
                if (await this.isBlocked(interaction)) return;
                if (!command) {
                    await safeReplyError(interaction, "Este comando não está disponível.");
                    return;
                }

                const cooldownMs = COMMAND_COOLDOWNS_MS[interaction.commandName];
                if (cooldownMs) {
                    const rateLimit = await checkRateLimit({
                        action: interaction.commandName,
                        userId: interaction.user.id,
                        limit: 1,
                        windowMs: cooldownMs,
                    });
                    if (!rateLimit.allowed) {
                        await safeReplyError(
                            interaction,
                            `Aguarde ${Math.ceil(rateLimit.resetIn / 1000)}s para usar /${interaction.commandName} de novo.`,
                        );
                        return;
                    }
                }

                if (await chooseActor(this.client, interaction, command)) return;
                if (await announceRpRoll(this.client, interaction, command)) return;
                await command.handleExecution(this.client, interaction);
            } catch (error) {
                if (isExpiredInteractionError(error)) {
                    console.warn(`Interação expirada em /${interaction.commandName}.`);
                    return;
                }
                console.error(`Erro no comando /${interaction.commandName}:`, error);
                await safeReplyError(
                    interaction,
                    error instanceof MatchParticipationError
                        ? error.message
                        : error instanceof Error && error.message.startsWith("Você narra mais de uma partida")
                          ? "Há mais de uma partida ativa vinculada a você. Peça à staff para encerrar a partida anterior ou remover sua atribuição nela antes de continuar."
                          : "Ocorreu um erro ao executar este comando.",
                );
            }
            return;
        }

        try {
            await this.routeComponent(interaction);
        } catch (error) {
            if (isExpiredInteractionError(error)) {
                console.warn("[router] interação de componente expirada:", describe(interaction));
                return;
            }
            console.error("[router] erro ao processar componente:", describe(interaction), error);
            await safeReplyError(interaction, error instanceof MatchParticipationError ? error.message : MESSAGES.generic);
        }
    }

    /** Consulta a blacklist; avisa o usuário e devolve true se ele não pode seguir (bloqueado ou consulta falhou). */
    private async isBlocked(interaction: Interaction): Promise<boolean> {
        try {
            if (!(await isUserBlacklisted(this.client, interaction.user.id))) return false;
            await safeReplyError(interaction, MESSAGES.blacklisted);
        } catch (error) {
            console.error("[router] falha ao consultar a blacklist:", describe(interaction), error);
            await safeReplyError(interaction, MESSAGES.generic);
        }
        return true;
    }

    /** Roteamento de botões, menus e modais. Qualquer exceção é tratada por `execute`. */
    private async routeComponent(interaction: Interaction): Promise<void> {
        if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
        // Collectors locais possuem sua própria guarda; não responder duas vezes aos seus IDs.
        const routed = [
            "rp:",
            "admin:",
            "street:",
            "competition:",
            "competicao:",
            "register:",
            "ficha:look",
            "money:look",
            CLUB_OFFER_PREFIX,
        ].some((prefix) => interaction.customId.startsWith(prefix));
        if (!routed) return;
        await ackComponent(interaction);
        if (await this.isBlocked(interaction)) return;
        if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith(CLUB_OFFER_PREFIX)) {
            await handleClubOffer(this.client, interaction);
            return;
        }
        if (interaction.isButton() && interaction.customId.startsWith(OVERVIEW_PREFIX)) {
            await handleOverview(this.client, interaction);
            return;
        }
        if (await handleNarration(this.client, interaction)) return;
        if (await handleActorSelection(this.client, interaction)) return;

        if (
            (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isUserSelectMenu()) &&
            (interaction.customId.startsWith(PLAYER_PANEL_PREFIX) || interaction.customId.startsWith("competicao:help:"))
        ) {
            await handlePlayerCompetitionPanel(this.client, interaction);
            return;
        }
        if (interaction.isButton() && interaction.customId.startsWith(RP_ROLL_PREFIX)) {
            await handleRpRoll(this.client, interaction);
            return;
        }
        if (interaction.isButton() && interaction.customId.startsWith(COMPETITION_PREFIX)) {
            try {
                await handleCompetitionButton(this.client, interaction);
            } catch (error) {
                if (isExpiredInteractionError(error)) return;
                console.error("[router] erro no painel de competição:", describe(interaction), error);
                await safeReplyError(interaction, MESSAGES.generic);
            }
            return;
        }
        if (
            (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) &&
            interaction.customId.startsWith(WIZARD_PREFIX)
        ) {
            await handleCompetitionWizard(this.client, interaction);
            return;
        }
        if (
            (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) &&
            interaction.customId.startsWith(COMPETITION_ADMIN_PREFIX)
        ) {
            await handleCompetitionAdminPanel(this.client, interaction);
            return;
        }
        if (interaction.isButton() && interaction.customId.startsWith("admin:")) {
            await handleAdminButton(this.client, interaction);
            return;
        }
        if (interaction.isButton() && interaction.customId === "register:open") {
            await handleRegisterButton(this.client, interaction);
            return;
        }
        try {
            if (await handleStreetComponent(this.client, interaction)) return;
        } catch (error) {
            if (isExpiredInteractionError(error)) return;
            console.error("[router] erro no amistoso:", describe(interaction), error);
            await safeReplyError(interaction, "Ocorreu um erro no amistoso.");
            return;
        }
        if (interaction.isButton() && interaction.customId === FICHA_LOOK_BUTTON) {
            await handleFichaLookButton(this.client, interaction);
            return;
        }
        if (interaction.isButton() && interaction.customId === MONEY_LOOK_BUTTON) {
            await handleMoneyLookButton(this.client, interaction);
            return;
        }
        if (interaction.isModalSubmit() && interaction.customId.startsWith(ADMIN_MODAL_PREFIX)) {
            await handleAdminModal(this.client, interaction);
            return;
        }
        if (interaction.isModalSubmit() && interaction.customId === "register:modal") {
            await handleRegisterModal(this.client, interaction);
            return;
        }
        if (interaction.isModalSubmit() && interaction.customId === FICHA_LOOK_MODAL) {
            await handleFichaLookModal(this.client, interaction);
            return;
        }
        if (interaction.isModalSubmit() && interaction.customId === MONEY_LOOK_MODAL) {
            await handleMoneyLookModal(this.client, interaction);
        }
    }
}
