import { PLAYER_ROLE_GUILD } from "../../config/playerRoles";
import { queuePlayerRoles, ROLES_PENDING, syncPlayerRoles } from "../../rp/playerRoles";
import { ChatInputCommandInteraction, MessageFlags, type Message } from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectButtons, collectSelect } from "../../controllers/collectorController";
import {
    fichaHubBannerAttachment,
    fichaWelcomeAttachment,
    sheetHubEmbed,
    sheetHubSelect,
} from "../../rp/sheetUi";
import { getSheet } from "../../rp/store";
import { findInfluencer } from "../../rp/influencerService";
import { influencerHubPayload } from "../../rp/professionUi";
import { createFichaSession, type FichaIds } from "../../rp/fichaSession";
import { onNationalitySelect, onPositionConfirm, onPositionStep, onProfessionSelect } from "../../rp/fichaCreateFlow";
import { onAllocationButton, onFintasRoll, onPromiseRoll, onSkillSelect } from "../../rp/fichaPromiseFlow";
import { onCancel, onHubSelect, onInfluencerClose, onRespecConfirm } from "../../rp/fichaHubActions";
import { replySheetView } from "../../rp/fichaSheetView";

export default class extends Command {
    constructor() {
        super("ficha", "Ficha do RP Dreemy Champions.");
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        const influencer = sheet ? null : await findInfluencer(client.prisma, interaction.user.id);
        const hasSheet = Boolean(sheet);
        const needsSetup = Boolean(sheet && !sheet.skillId);
        const hubId = randomUUID();
        const needsWelcome = (!hasSheet && !influencer) || needsSetup;
        const body = influencer
            ? influencerHubPayload(hubId, influencer)
            : {
                  embeds: [sheetHubEmbed(hasSheet, needsSetup, sheet)],
                  components: [sheetHubSelect(hubId, hasSheet, needsSetup)],
                  files: needsWelcome ? [fichaWelcomeAttachment()] : [fichaHubBannerAttachment()],
              };
        const message =
            interaction.deferred || interaction.replied
                ? await interaction.editReply(body)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message;
        if (needsWelcome && interaction.guildId === PLAYER_ROLE_GUILD) {
            await queuePlayerRoles(client.prisma, interaction.guildId, interaction.user.id);
            if (!(await syncPlayerRoles(client, interaction.guildId, interaction.user.id)))
                await interaction.followUp({ content: ROLES_PENDING, flags: MessageFlags.Ephemeral });
        }
        if (!message) return;
        this.bindHub(client, interaction, message, {
            hubId,
            skillId: randomUUID(),
            respecConfirm: randomUUID(),
            respecCancel: randomUUID(),
            positionPrevious: randomUUID(),
            positionConfirm: randomUUID(),
            positionNext: randomUUID(),
        });
    }

    /** Liga os coletores do painel; cada componente delega para o módulo do seu passo (`rp/ficha*.ts`). */
    private bindHub(client: DreemyClient, interaction: ChatInputCommandInteraction, message: Message, ids: FichaIds) {
        const session = createFichaSession(client, interaction, message, ids, (source, showNextStep, showTrainingPrompt) =>
            this.replySheet(client, source, interaction.user.id, message, showNextStep, showTrainingPrompt),
        );
        const { state } = session;

        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.hubId, ids.skillId, ...session.nationalityIds, session.professionId],
            skipDefer: true,
            time: 180_000,
            multiple: true,
            onCollect: async (select) => {
                if (session.nationalityIds.includes(select.customId)) return onNationalitySelect(session, select);
                if (select.customId === session.professionId) return onProfessionSelect(session, select);
                if (select.customId === ids.hubId) return onHubSelect(session, select);
                if (select.customId === ids.skillId) return onSkillSelect(session, select);
            },
            onEnd: async () => {
                if (!state.leftHub) await message.edit({ components: [] }).catch(() => undefined);
            },
        });

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [session.allocationId],
            skipDefer: true,
            time: 180_000,
            multiple: true,
            onCollect: (button) => onAllocationButton(session, button),
        });

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [
                ids.positionPrevious,
                ids.positionConfirm,
                ids.positionNext,
                ids.respecConfirm,
                ids.respecCancel,
                session.promiseId,
                session.fintasId,
                session.finishId,
                session.influencerCloseId,
            ],
            time: 180_000,
            multiple: true,
            onCollect: async (button) => {
                if (state.leftHub) return;
                const id = button.customId;
                if (id === session.promiseId) return onPromiseRoll(session, button);
                if (id === session.fintasId) return onFintasRoll(session, button);
                if (id === session.finishId) {
                    state.leftHub = true;
                    return session.replySheet(button, true);
                }
                if (id === ids.positionPrevious || id === ids.positionNext) return onPositionStep(session, button);
                if (id === ids.positionConfirm) return onPositionConfirm(session, button);
                if (id === session.influencerCloseId) return onInfluencerClose(session, button);
                if (id === ids.respecCancel) return onCancel(session, button);
                return onRespecConfirm(session, button);
            },
        });
    }

    private replySheet(...args: Parameters<typeof replySheetView>) {
        return replySheetView(...args);
    }
}
