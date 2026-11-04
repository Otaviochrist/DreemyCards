import {
    ActionRowBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ChatInputCommandInteraction,
    MessageFlags,
    type Message,
    type MessageComponentInteraction,
} from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { randomUUID } from "node:crypto";
import { ensureWallet, financialTransaction, moveWallet } from "../../economy/wallet";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectButtons, collectSelect, collectUserSelect } from "../../controllers/collectorController";
import { clubCrestFor } from "../../ui/clubBanner";
import { normalizePlayerName, sheetPlayerName, withPlayerName } from "../../rp/sheetIdentity";
import { playerCareer } from "../../competitions/career";
import { careerEmbed, careerNavigation, careerUserSelect, careerYears, type CareerPage } from "../../rp/careerUi";
import { RESPEC_BASE_PRICE, RP_POSITIONS, starsFromCreationRoll, type RpAttr, type RpPosition, type RpSkillId } from "../../config/rp";
import { rollDie } from "../../rp/dice";
import {
    FICHA_PAGE_COUNT,
    confirmRow,
    confirmThirdSlot,
    createSkillSelect,
    createSkillStepEmbed,
    fichaHubBannerAttachment,
    fichaResetBannerAttachment,
    fichaSkillsAttachment,
    fichaTrainingResultBannerAttachment,
    fichaWelcomeAttachment,
    positionPreviewButtons,
    positionPreviewBanner,
    positionPreviewEmbed,
    resetAttributeEmbed,
    sheetHubEmbed,
    sheetHubSelect,
    sheetPayload,
    thirdSlotEmbed,
    trainErrorEmbed,
    trainingResultEmbed,
    type FichaHubAction,
} from "../../rp/sheetUi";
import { applyTrainPoint, getSheet, initialSheetProgress, resolveTraining } from "../../rp/store";
import { replySceneError } from "../../ui/theme";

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
        const body = {
            embeds: [sheetHubEmbed(hasSheet, needsSetup, sheet)],
            components: [sheetHubSelect(hubId, hasSheet, needsSetup)],
            files: needsWelcome ? [fichaWelcomeAttachment()] : [fichaHubBannerAttachment()],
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
        let pendingName: string | null = null;
        let pendingPosition: RpPosition | null = null;
        let positionIndex = 0;
        let leftHub = false;

        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.hubId, ids.skillId],
            skipDefer: true,
            time: 180_000,
            multiple: true,
            onCollect: async (select) => {
                if (select.customId === ids.hubId) {
                    const action = select.values[0] as FichaHubAction;
                    if (action === "criar") {
                        const modalId = randomUUID();
                        const existing = await getSheet(client, interaction.user.id);
                        const input = new TextInputBuilder()
                            .setCustomId("playerName")
                            .setLabel("Nome do jogador")
                            .setStyle(TextInputStyle.Short)
                            .setRequired(true)
                            .setMinLength(2)
                            .setMaxLength(40)
                            .setPlaceholder("Como seu jogador será chamado?");
                        const previousName = sheetPlayerName(existing?.stats);
                        if (previousName) input.setValue(previousName);
                        await select.showModal(
                            new ModalBuilder()
                                .setCustomId(modalId)
                                .setTitle("Criar ficha")
                                .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input)),
                        );
                        const submitted = await select
                            .awaitModalSubmit({
                                time: 60_000,
                                filter: (modal) => modal.customId === modalId && modal.user.id === interaction.user.id,
                            })
                            .catch(() => null);
                        if (!submitted) return;
                        const name = normalizePlayerName(submitted.fields.getTextInputValue("playerName"));
                        if (!name) {
                            await submitted.reply({ content: "Use um nome de 2 a 40 caracteres.", flags: MessageFlags.Ephemeral });
                            return;
                        }
                        pendingName = name;
                        await submitted.deferUpdate();
                        positionIndex = 0;
                        pendingPosition = RP_POSITIONS[positionIndex];
                        await submitted.editReply({
                            embeds: [positionPreviewEmbed(pendingPosition, positionIndex)],
                            components: [
                                positionPreviewButtons(ids.positionPrevious, ids.positionConfirm, ids.positionNext, positionIndex),
                            ],
                            files: [positionPreviewBanner(pendingPosition)],
                            attachments: [],
                        });
                        return;
                    }
                    await select.deferUpdate();
                    if (action === "ver") {
                        leftHub = true;
                        return this.replySheet(client, select, interaction.user.id, message);
                    }
                    if (action === "carreira") {
                        leftHub = true;
                        return this.replyCareer(client, select, interaction.user.id, message);
                    }
                    if (action === "treinar") {
                        const sheet = await getSheet(client, interaction.user.id);
                        if (!sheet) {
                            await select.followUp({
                                embeds: [trainErrorEmbed("Não há ficha neste Discord.")],
                            });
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
                            embeds: [trainingResultEmbed(result.outcome, result.sheet.xp)],
                            files: [fichaTrainingResultBannerAttachment()],
                        });
                        return;
                    }
                    if (action === "atribuir_treino") {
                        const sheet = await getSheet(client, interaction.user.id);
                        if (!sheet) {
                            await select.followUp({
                                embeds: [trainErrorEmbed("Não há ficha neste Discord.")],
                                flags: MessageFlags.Ephemeral,
                            });
                            return;
                        }
                        leftHub = true;
                        return this.replySheet(client, select, interaction.user.id, message, false, true);
                    }
                    if (action === "redistribuir") {
                        await select.editReply({
                            embeds: [resetAttributeEmbed()],
                            components: [confirmRow(ids.respecConfirm, ids.respecCancel, "Confirmar redistribuir")],
                            files: [fichaResetBannerAttachment()],
                            attachments: [],
                        });
                    }
                    return;
                }
                if (select.customId === ids.skillId) {
                    await select.deferUpdate();
                    if (!pendingPosition || !pendingName) {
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
                                stats: withPlayerName(existing.stats, pendingName) as unknown as InputJsonValue,
                                skillId: select.values[0] as RpSkillId,
                                dice: progress.dice as unknown as InputJsonValue,
                                trained: progress.trained,
                            },
                        });
                    } else {
                        await client.prisma.dreemyrp_sheets.create({
                            data: {
                                discordId: interaction.user.id,
                                stats: withPlayerName(null, pendingName) as unknown as InputJsonValue,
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
                        files: [fichaHubBannerAttachment()],
                        attachments: [],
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
        return financialTransaction(client.prisma, async (tx) => {
            const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId } });
            if (!sheet) return { ok: false, cause: "Não há ficha neste Discord." } as const;
            const progress = initialSheetProgress(sheet.position as RpPosition);
            if (sheet.respecs >= 1) {
                const price = RESPEC_BASE_PRICE * 2n ** BigInt(sheet.respecs - 1);
                if ((await ensureWallet(tx, discordId)).balance < price) {
                    return { ok: false, cause: "Saldo pessoal insuficiente para redistribuir." } as const;
                }
                await moveWallet(tx, discordId, -price, "sheet.respec", discordId);
            }
            await tx.dreemyrp_sheets.update({
                where: { uuid: sheet.uuid },
                data: {
                    dice: progress.dice as unknown as InputJsonValue,
                    trained: progress.trained,
                    respecs: sheet.respecs + 1,
                },
            });
            return { ok: true } as const;
        });
    }

    private async replySheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction | MessageComponentInteraction,
        discordId: string,
        message?: Message,
        showNextStep = false,
        showTrainingPrompt = false,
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
        const payload = sheetPayload(client, user, sheet, sheetIds, 0, canTrain, canTrain, showNextStep, showTrainingPrompt);
        const body = { embeds: payload.embeds, files: payload.files, components: payload.components };
        const editBody = { ...body, attachments: [] };
        const sent =
            message ??
            (interaction.deferred || interaction.replied
                ? await interaction.editReply(editBody)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message);
        if (message) await interaction.editReply(editBody);
        if (sent) this.bindSheet(client, interaction, sent as Message, sheetIds, canTrain, showNextStep, showTrainingPrompt);
    }

    private async replyCareer(client: DreemyClient, select: MessageComponentInteraction, discordId: string, message: Message) {
        const selectId = randomUUID();
        const navigationIds = { newer: randomUUID(), total: randomUUID(), older: randomUUID() };
        let user = discordId === select.user.id ? select.user : await client.users.fetch(discordId);
        let career = await playerCareer(client.prisma, select.guildId!, discordId);
        let page: CareerPage = careerYears(career)[0] ?? null;
        let busy = false;
        const render = async (target: { editReply: (data: object) => Promise<unknown> }) => {
            const embed = careerEmbed(user, career, page, (name) => {
                const normalize = (value: string) =>
                    value
                        .normalize("NFD")
                        .replace(/[\u0300-\u036f]/g, "")
                        .toLowerCase()
                        .replace(/[^a-z0-9]/g, "");
                return client.emojis.cache.find((emoji) => normalize(emoji.name ?? "") === normalize(name))?.toString() ?? name;
            });
            const currentPage = page === null || page === careerYears(career)[0];
            const club = currentPage ? career.identity?.club : career.seasons.find((season) => season.season === page)?.clubs?.[0];
            const crest = club ? clubCrestFor(club) : null;
            if (crest) embed.setThumbnail(crest.url);
            await target.editReply({
                embeds: [embed],
                components: [
                    careerUserSelect(selectId),
                    careerNavigation(career, page, navigationIds, user.id === select.user.id && Boolean(career.identity?.look)),
                ],
                files: crest ? [crest.file] : [],
                attachments: [],
            });
        };
        await render(select);
        const buttons = collectButtons({
            client,
            message,
            allowedUserIds: [select.user.id],
            customIds: Object.values(navigationIds),
            time: 180_000,
            multiple: true,
            onCollect: async (button) => {
                if (busy) return;
                busy = true;
                try {
                    const years = careerYears(career);
                    const index = page === null ? -1 : years.indexOf(page);
                    if (button.customId === navigationIds.total) page = page === null ? (years[0] ?? null) : null;
                    else if (button.customId === navigationIds.newer && index > 0) page = years[index - 1];
                    else if (button.customId === navigationIds.older && index >= 0 && index < years.length - 1) page = years[index + 1];
                    await render(button);
                } finally {
                    busy = false;
                }
            },
        });
        collectUserSelect({
            client,
            message,
            allowedUserIds: [select.user.id],
            customIds: [selectId],
            time: 180_000,
            multiple: true,
            onCollect: async (picker) => {
                if (busy) return;
                busy = true;
                try {
                    const id = picker.values[0];
                    const nextUser = id === select.user.id ? select.user : await client.users.fetch(id);
                    const nextCareer = await playerCareer(client.prisma, select.guildId!, id);
                    user = nextUser;
                    career = nextCareer;
                    page = careerYears(career)[0] ?? null;
                    await render(picker);
                } finally {
                    busy = false;
                }
            },
            onEnd: async () => {
                buttons.stop();
                await message.edit({ components: [] }).catch(() => undefined);
            },
        });
    }

    private bindSheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction | MessageComponentInteraction,
        message: Message,
        ids: SheetIds,
        canTrain: boolean,
        showNextStep: boolean,
        showTrainingPrompt: boolean,
    ) {
        let page = 0;
        let pending: RpAttr | null = null;

        const render = async (
            buttonOrSelect: { editReply: (data: object) => Promise<unknown> },
            sheet: NonNullable<Awaited<ReturnType<typeof getSheet>>>,
        ) => {
            await buttonOrSelect.editReply(
                sheetPayload(client, interaction.user, sheet, ids, page, canTrain, canTrain, showNextStep, showTrainingPrompt),
            );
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
