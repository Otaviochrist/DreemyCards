import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags, type Message, type MessageComponentInteraction } from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectButtons, collectSelect } from "../../controllers/collectorController";
import { RESPEC_BASE_PRICE, RP_POSITIONS, starsFromCreationRoll, type RpAttr, type RpPosition, type RpSkillId } from "../../config/rp";
import { rollDie } from "../../rp/dice";
import {
    FICHA_PAGE_COUNT,
    confirmRow,
    confirmThirdSlot,
    createSkillSelect,
    createSkillStepEmbed,
    fichaSkillsAttachment,
    fichaWelcomeAttachment,
    positionPreviewButtons,
    positionPreviewBanner,
    positionPreviewEmbed,
    sheetHubEmbed,
    sheetHubSelect,
    sheetPayload,
    thirdSlotEmbed,
    trainErrorEmbed,
    type FichaHubAction,
} from "../../rp/sheetUi";
import { parseSheetLook } from "../../rp/sheetLook";
import { applyTrainPoint, getSheet, initialSheetProgress } from "../../rp/store";
import { fichaBannerAttachment } from "../../ui/fichaBanner";
import { COLORS, replySceneError } from "../../ui/theme";

type SheetIds = {
    prev: string;
    next: string;
    select: string;
    confirm: string;
    cancel: string;
};

export default class extends Command {
    constructor() {
        super("ficha", "Ficha do RP Dreemy Champions.");
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        const hasSheet = Boolean(sheet);
        const needsSetup = Boolean(sheet && !sheet.skillId);
        const hubId = randomUUID();
        const skillId = randomUUID();
        const positionPrevious = randomUUID();
        const positionConfirm = randomUUID();
        const positionNext = randomUUID();
        const respecConfirm = randomUUID();
        const respecCancel = randomUUID();
        const needsWelcome = !hasSheet || needsSetup;
        const needsDefaultBanner = Boolean(sheet && !needsSetup && !parseSheetLook(sheet).bannerUrl);
        const body = {
            embeds: [sheetHubEmbed(hasSheet, needsSetup, sheet)],
            components: [sheetHubSelect(hubId, hasSheet, needsSetup)],
            files: needsWelcome ? [fichaWelcomeAttachment()] : needsDefaultBanner ? [fichaBannerAttachment()] : [],
        };
        const message =
            interaction.deferred || interaction.replied
                ? await interaction.editReply(body)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message;
        if (!message) return;
        this.bindHub(client, interaction, message, {
            hubId,
            skillId,
            respecConfirm,
            respecCancel,
            positionPrevious,
            positionConfirm,
            positionNext,
        });
    }

    private bindHub(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction,
        message: Message,
        ids: {
            hubId: string;
            skillId: string;
            respecConfirm: string;
            respecCancel: string;
            positionPrevious: string;
            positionConfirm: string;
            positionNext: string;
        },
    ) {
        let pendingPosition: RpPosition | null = null;
        let positionIndex = 0;
        let leftHub = false;

        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.hubId, ids.skillId],
            time: 180_000,
            multiple: true,
            onCollect: async (select) => {
                if (select.customId === ids.hubId) {
                    const action = select.values[0] as FichaHubAction;
                    if (action === "criar") {
                        positionIndex = 0;
                        pendingPosition = RP_POSITIONS[positionIndex];
                        await select.editReply({
                            embeds: [positionPreviewEmbed(pendingPosition, positionIndex)],
                            components: [
                                positionPreviewButtons(ids.positionPrevious, ids.positionConfirm, ids.positionNext, positionIndex),
                            ],
                            files: [positionPreviewBanner(pendingPosition)],
                            attachments: [],
                        });
                        return;
                    }
                    if (action === "ver") {
                        leftHub = true;
                        return this.replySheet(client, select, interaction.user.id, message);
                    }
                    if (action === "treinar") {
                        const sheet = await getSheet(client, interaction.user.id);
                        if (!sheet) {
                            await select.followUp({
                                embeds: [trainErrorEmbed("Não há ficha neste Discord.")],
                                flags: MessageFlags.Ephemeral,
                            });
                            return;
                        }
                        if (sheet.xp < 1) {
                            await select.followUp({
                                embeds: [trainErrorEmbed("Sem XP para treinar. Jogue uma partida para ganhar XP.")],
                                flags: MessageFlags.Ephemeral,
                            });
                            return;
                        }
                        leftHub = true;
                        return this.replySheet(client, select, interaction.user.id, message);
                    }
                    if (action === "redistribuir") {
                        await select.editReply({
                            embeds: [
                                new EmbedBuilder()
                                    .setTitle("Redistribuir treinos")
                                    .setColor(COLORS.warning)
                                    .setDescription(
                                        "Zera os treinos escolhidos e mantém a vantagem da posição. A 1ª vez é grátis; as próximas cobram euros.",
                                    ),
                            ],
                            components: [confirmRow(ids.respecConfirm, ids.respecCancel, "Confirmar redistribuir")],
                            files: [],
                        });
                    }
                    return;
                }
                if (select.customId === ids.skillId) {
                    if (!pendingPosition) {
                        await select.followUp({
                            content: "Escolhe a posição de novo em `/ficha`.",
                            flags: MessageFlags.Ephemeral,
                        });
                        return;
                    }
                    const existing = await getSheet(client, interaction.user.id);
                    if (existing?.skillId) {
                        await select.followUp({
                            embeds: [trainErrorEmbed("Você já tem ficha neste Discord.")],
                            flags: MessageFlags.Ephemeral,
                        });
                        return;
                    }
                    const progress = initialSheetProgress(pendingPosition);
                    if (existing) {
                        await client.prisma.dreemyrp_sheets.update({
                            where: { uuid: existing.uuid },
                            data: {
                                position: pendingPosition,
                                skillId: select.values[0] as RpSkillId,
                                dice: progress.dice as unknown as InputJsonValue,
                                trained: progress.trained,
                            },
                        });
                    } else {
                        await client.prisma.dreemyrp_sheets.create({
                            data: {
                                discordId: interaction.user.id,
                                position: pendingPosition,
                                dice: progress.dice as unknown as InputJsonValue,
                                fintas: starsFromCreationRoll(rollDie(12)),
                                skillId: select.values[0] as RpSkillId,
                                trained: progress.trained,
                            },
                        });
                    }
                    leftHub = true;
                    return this.replySheet(client, select, interaction.user.id, message, true);
                }
            },
            onEnd: async () => {
                if (!leftHub) await message.edit({ components: [] }).catch(() => undefined);
            },
        });

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.positionPrevious, ids.positionConfirm, ids.positionNext, ids.respecConfirm, ids.respecCancel],
            time: 180_000,
            multiple: true,
            onCollect: async (button) => {
                if (button.customId === ids.positionPrevious || button.customId === ids.positionNext) {
                    const direction = button.customId === ids.positionPrevious ? -1 : 1;
                    positionIndex = Math.max(0, Math.min(RP_POSITIONS.length - 1, positionIndex + direction));
                    pendingPosition = RP_POSITIONS[positionIndex];
                    await button.editReply({
                        embeds: [positionPreviewEmbed(pendingPosition, positionIndex)],
                        components: [positionPreviewButtons(ids.positionPrevious, ids.positionConfirm, ids.positionNext, positionIndex)],
                        files: [positionPreviewBanner(pendingPosition)],
                        attachments: [],
                    });
                    return;
                }
                if (button.customId === ids.positionConfirm) {
                    if (!pendingPosition) return;
                    await button.editReply({
                        embeds: [createSkillStepEmbed()],
                        components: [createSkillSelect(ids.skillId)],
                        files: [fichaSkillsAttachment()],
                        attachments: [],
                    });
                    return;
                }
                if (button.customId === ids.respecCancel) {
                    const sheet = await getSheet(client, interaction.user.id);
                    await button.editReply({
                        embeds: [sheetHubEmbed(Boolean(sheet), false, sheet)],
                        components: [sheetHubSelect(ids.hubId, Boolean(sheet))],
                        files: sheet && !parseSheetLook(sheet).bannerUrl ? [fichaBannerAttachment()] : [],
                    });
                    return;
                }
                const done = await this.applyRespec(client, interaction.user.id);
                if (!done.ok) {
                    await button.followUp({
                        embeds: [trainErrorEmbed(done.cause)],
                        flags: MessageFlags.Ephemeral,
                    });
                    return;
                }
                leftHub = true;
                return this.replySheet(client, button, interaction.user.id, message);
            },
        });
    }

    private ids(): SheetIds {
        return {
            prev: randomUUID(),
            next: randomUUID(),
            select: randomUUID(),
            confirm: randomUUID(),
            cancel: randomUUID(),
        };
    }

    private async applyRespec(client: DreemyClient, discordId: string): Promise<{ ok: true } | { ok: false; cause: string }> {
        const sheet = await getSheet(client, discordId);
        if (!sheet) return { ok: false, cause: "Não há ficha neste Discord." };
        const progress = initialSheetProgress(sheet.position as RpPosition);
        if (sheet.respecs >= 1) {
            const user = await client.prisma.dreemycards_users.findUnique({ where: { id: discordId } });
            const price = RESPEC_BASE_PRICE * 2n ** BigInt(sheet.respecs - 1);
            if (!user || user.money < price) {
                return { ok: false, cause: "Não dá para redistribuir de novo sem euros no DreemyCards." };
            }
            await client.prisma.dreemycards_users.update({ where: { id: user.id }, data: { money: user.money - price } });
        }
        await client.prisma.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: {
                dice: progress.dice as unknown as InputJsonValue,
                trained: progress.trained,
                respecs: sheet.respecs + 1,
            },
        });
        return { ok: true };
    }

    private async replySheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction | MessageComponentInteraction,
        discordId: string,
        message?: Message,
        showNextStep = false,
    ) {
        const sheet = await getSheet(client, discordId);
        if (!sheet) {
            if (interaction.isChatInputCommand()) {
                return replySceneError(interaction, {
                    title: "Sem ficha",
                    cause: "Não há ficha neste Discord.",
                    command: "/ficha",
                });
            }
            await interaction.followUp({
                embeds: [trainErrorEmbed("Não há ficha neste Discord.")],
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        const user = interaction.user.id === discordId ? interaction.user : await client.users.fetch(discordId);
        const sheetIds = this.ids();
        const canTrain = interaction.user.id === discordId;
        const payload = sheetPayload(client, user, sheet, sheetIds, 0, canTrain, canTrain, showNextStep);
        const body = { embeds: payload.embeds, files: payload.files, components: payload.components };
        const sent =
            message ??
            (interaction.deferred || interaction.replied
                ? await interaction.editReply(body)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message);
        if (message) await interaction.editReply(body);
        if (sent) this.bindSheet(client, interaction, sent as Message, sheetIds, canTrain, showNextStep);
    }

    private bindSheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction | MessageComponentInteraction,
        message: Message,
        ids: SheetIds,
        canTrain: boolean,
        showNextStep: boolean,
    ) {
        let page = 0;
        let pending: RpAttr | null = null;

        const render = async (
            buttonOrSelect: { editReply: (data: object) => Promise<unknown> },
            sheet: NonNullable<Awaited<ReturnType<typeof getSheet>>>,
        ) => {
            await buttonOrSelect.editReply(sheetPayload(client, interaction.user, sheet, ids, page, canTrain, canTrain, showNextStep));
        };

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.prev, ids.next, ids.confirm, ids.cancel],
            time: 180_000,
            multiple: true,
            onCollect: async (button) => {
                const sheet = await getSheet(client, interaction.user.id);
                if (!sheet) return;
                if (button.customId === ids.prev) {
                    page = Math.max(0, page - 1);
                    await render(button, sheet);
                    return;
                }
                if (button.customId === ids.next) {
                    page = Math.min(FICHA_PAGE_COUNT - 1, page + 1);
                    await render(button, sheet);
                    return;
                }
                if (button.customId === ids.cancel) {
                    pending = null;
                    await render(button, sheet);
                    return;
                }
                if (button.customId === ids.confirm && pending) {
                    const result = await applyTrainPoint(client, sheet, pending, true);
                    pending = null;
                    if (!result.ok) {
                        await button.followUp({ embeds: [trainErrorEmbed(result.error)], flags: MessageFlags.Ephemeral });
                        return;
                    }
                    await render(button, result.sheet);
                }
            },
            onEnd: async () => {
                await message.edit({ components: [] }).catch(() => undefined);
            },
        });
        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.select],
            time: 180_000,
            multiple: true,
            onCollect: async (select) => {
                const attr = select.values[0] as RpAttr;
                const sheet = await getSheet(client, interaction.user.id);
                if (!sheet) return;
                const result = await applyTrainPoint(client, sheet, attr, false);
                if (!result.ok && result.needsConfirm) {
                    pending = result.needsConfirm;
                    await select.editReply({
                        embeds: [thirdSlotEmbed(result.needsConfirm)],
                        components: [confirmThirdSlot(ids.confirm, ids.cancel)],
                        files: [],
                    });
                    return;
                }
                if (!result.ok) {
                    await select.followUp({ embeds: [trainErrorEmbed(result.error)], flags: MessageFlags.Ephemeral });
                    return;
                }
                await render(select, result.sheet);
            },
        });
    }
}
