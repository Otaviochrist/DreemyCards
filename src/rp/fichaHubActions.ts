import { MessageFlags, type ButtonInteraction, type StringSelectMenuInteraction } from "discord.js";
import { parseFichaHubAction, parseInfluencerHubAction } from "./fichaHub";
import { closeInfluencer, findInfluencer } from "./influencerService";
import { influencerClosedPayload, influencerCloseConfirmPayload, influencerHubPayload } from "./professionUi";
import { ROLES_PENDING, syncPlayerRoles } from "./playerRoles";
import { respecSheet } from "./sheetService";
import {
    confirmRow,
    fichaHubBannerAttachment,
    fichaResetBannerAttachment,
    fichaTrainingResultBannerAttachment,
    resetAttributeEmbed,
    sheetHubEmbed,
    sheetHubSelect,
    trainErrorEmbed,
    trainingResultEmbed,
} from "./sheetUi";
import { getSheet, resolveTraining } from "./store";
import { openCreateModal } from "./fichaCreateFlow";
import { replyCareer } from "./fichaCareerView";
import type { FichaSession } from "./fichaSession";

const NO_SHEET = "Não há ficha neste Discord.";

/** Menu inicial do `/ficha`: ações do Influencer e do jogador. */
export async function onHubSelect(session: FichaSession, select: StringSelectMenuInteraction) {
    const { client, interaction, ids, state } = session;
    const influencerAction = parseInfluencerHubAction(select.values[0]);
    if (influencerAction) {
        await select.deferUpdate();
        const profile = await findInfluencer(client.prisma, interaction.user.id);
        if (!profile) {
            await select.followUp({ content: "Você não tem cadastro de Influencer neste Discord.", flags: MessageFlags.Ephemeral });
            return;
        }
        await select.editReply(
            influencerAction === "ver_perfil"
                ? influencerHubPayload(ids.hubId, profile)
                : influencerCloseConfirmPayload(session.influencerCloseId, ids.respecCancel),
        );
        return;
    }
    const action = parseFichaHubAction(select.values[0]);
    if (action === "criar") {
        await openCreateModal(session, select);
        return;
    }
    await select.deferUpdate();
    if (action === "ver") {
        state.leftHub = true;
        await session.replySheet(select);
        return;
    }
    if (action === "carreira") {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet?.skillId) {
            await select.followUp({ content: "Configure sua ficha para acessar a carreira.", flags: MessageFlags.Ephemeral });
            return;
        }
        state.leftHub = true;
        await replyCareer(client, select, interaction.user.id, session.message);
        return;
    }
    if (action === "treinar") {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) {
            await select.followUp({ embeds: [trainErrorEmbed(NO_SHEET)] });
            return;
        }
        const result = await resolveTraining(client, sheet);
        if (!result.ok) {
            await select.followUp({
                embeds: [
                    trainErrorEmbed(
                        result.reason === "cooldown"
                            ? "Você já treinou hoje. Volte amanhã para treinar novamente."
                            : "Não foi possível concluir o treino. Tente novamente abrindo o painel da ficha.",
                    ),
                ],
            });
            return;
        }
        await select.followUp({
            embeds: [trainingResultEmbed(result.outcome, result.sheet.xp, result.sheet.promiseDiscounts)],
            files: [fichaTrainingResultBannerAttachment()],
        });
        return;
    }
    if (action === "atribuir_treino") {
        if (!(await getSheet(client, interaction.user.id))) {
            await select.followUp({ embeds: [trainErrorEmbed(NO_SHEET)], flags: MessageFlags.Ephemeral });
            return;
        }
        state.leftHub = true;
        await session.replySheet(select, false, true);
        return;
    }
    if (action === "redistribuir") {
        const sheet = await getSheet(client, interaction.user.id);
        state.allocation = sheet?.promiseFaces?.length ? { kind: "respec", sheetId: sheet.uuid, faces: sheet.promiseFaces } : undefined;
        await select.editReply({
            content: state.allocation ? "Escolha novamente onde aplicar as três faces de Promessa." : "",
            embeds: [resetAttributeEmbed(Boolean(state.allocation))],
            components: [
                confirmRow(state.allocation ? session.allocationId : ids.respecConfirm, ids.respecCancel, "Confirmar redistribuir"),
            ],
            files: [fichaResetBannerAttachment()],
            attachments: [],
        });
    }
}

export async function onInfluencerClose(session: FichaSession, button: ButtonInteraction) {
    const { client, interaction } = session;
    const done = await closeInfluencer(client.prisma, interaction.guildId, interaction.user.id);
    if (!done.ok) {
        await button.followUp({ content: done.cause, flags: MessageFlags.Ephemeral });
        return;
    }
    session.state.leftHub = true;
    await button.editReply(influencerClosedPayload());
    if (!(await syncPlayerRoles(client, interaction.guildId, interaction.user.id)))
        await button.followUp({ content: ROLES_PENDING, flags: MessageFlags.Ephemeral });
}

/** Botão Cancelar: descarta o passo em andamento e volta ao menu inicial. */
export async function onCancel(session: FichaSession, button: ButtonInteraction) {
    const { client, interaction, ids, state } = session;
    state.allocation = undefined;
    state.creationRoll = undefined;
    const profile = await findInfluencer(client.prisma, interaction.user.id);
    if (profile) {
        await button.editReply(influencerHubPayload(ids.hubId, profile));
        return;
    }
    const sheet = await getSheet(client, interaction.user.id);
    await button.editReply({
        content: "",
        embeds: [sheetHubEmbed(Boolean(sheet), Boolean(sheet && !sheet.skillId), sheet)],
        components: [sheetHubSelect(ids.hubId, Boolean(sheet), Boolean(sheet && !sheet.skillId))],
        files: [fichaHubBannerAttachment()],
        attachments: [],
    });
}

/** Confirma a redistribuição simples (sem Promessa): custo e novos treináveis ficam em `respecSheet`. */
export async function onRespecConfirm(session: FichaSession, button: ButtonInteraction) {
    const { client, interaction } = session;
    const done = await respecSheet(client.prisma, interaction.user.id);
    if (!done.ok) {
        await button.followUp({ embeds: [trainErrorEmbed(done.cause)], flags: MessageFlags.Ephemeral });
        return;
    }
    session.state.leftHub = true;
    await session.replySheet(button);
}
