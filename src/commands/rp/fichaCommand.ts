import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags, type Message, type MessageComponentInteraction } from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectButtons, collectSelect } from "../../controllers/collectorController";
import { RESPEC_BASE_PRICE, starsFromCreationRoll, type RpAttr, type RpPosition, type RpSkillId } from "../../config/rp";
import { rollDie } from "../../rp/dice";
import {
    FICHA_PAGE_COUNT,
    confirmRow,
    confirmThirdSlot,
    createPositionSelect,
    createSkillSelect,
    createStepEmbed,
    sheetHubEmbed,
    sheetHubSelect,
    sheetPayload,
    thirdSlotEmbed,
    trainErrorEmbed,
    type FichaHubAction,
} from "../../rp/sheetUi";
import { applyTrainPoint, getSheet } from "../../rp/store";
import { emptyDice } from "../../rp/types";
import { COLORS, replySceneError } from "../../ui/theme";

type SheetIds = { prev: string; next: string; select: string; confirm: string; cancel: string };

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
        const posId = randomUUID();
        const skillId = randomUUID();
        const respecConfirm = randomUUID();
        const respecCancel = randomUUID();
        const body = {
            embeds: [sheetHubEmbed(hasSheet, needsSetup)],
            components: [sheetHubSelect(hubId, hasSheet, needsSetup)],
        };
        const message =
            interaction.deferred || interaction.replied
                ? await interaction.editReply(body)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message;
        if (!message) return;
        this.bindHub(client, interaction, message, { hubId, posId, skillId, respecConfirm, respecCancel });
    }

    private bindHub(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction,
        message: Message,
        ids: { hubId: string; posId: string; skillId: string; respecConfirm: string; respecCancel: string },
    ) {
        let pendingPosition: RpPosition | null = null;
        let leftHub = false;

        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.hubId, ids.posId, ids.skillId],
            time: 120_000,
            multiple: true,
            onCollect: async (select) => {
                if (select.customId === ids.hubId) {
                    const action = select.values[0] as FichaHubAction;
                    if (action === "criar") {
                        pendingPosition = null;
                        await select.editReply({
                            embeds: [createStepEmbed("posicao")],
                            components: [createPositionSelect(ids.posId)],
                            files: [],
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
                                    .setDescription("Zera os dados treinados. A 1ª vez é grátis; as próximas cobram euros."),
                            ],
                            components: [confirmRow(ids.respecConfirm, ids.respecCancel, "Confirmar redistribuir")],
                            files: [],
                        });
                    }
                    return;
                }
                if (select.customId === ids.posId) {
                    pendingPosition = select.values[0] as RpPosition;
                    await select.editReply({
                        embeds: [createStepEmbed("habilidade")],
                        components: [createSkillSelect(ids.skillId)],
                        files: [],
                    });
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
                    if (existing) {
                        await client.prisma.dreemyrp_sheets.update({
                            where: { uuid: existing.uuid },
                            data: { position: pendingPosition, skillId: select.values[0] as RpSkillId },
                        });
                    } else {
                        await client.prisma.dreemyrp_sheets.create({
                            data: {
                                discordId: interaction.user.id,
                                position: pendingPosition,
                                dice: emptyDice() as unknown as InputJsonValue,
                                fintas: starsFromCreationRoll(rollDie(12)),
                                skillId: select.values[0] as RpSkillId,
                                trained: [],
                            },
                        });
                    }
                    leftHub = true;
                    return this.replySheet(client, select, interaction.user.id, message);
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
            customIds: [ids.respecConfirm, ids.respecCancel],
            time: 120_000,
            multiple: true,
            onCollect: async (button) => {
                if (button.customId === ids.respecCancel) {
                    const sheet = await getSheet(client, interaction.user.id);
                    await button.editReply({
                        embeds: [sheetHubEmbed(Boolean(sheet))],
                        components: [sheetHubSelect(ids.hubId, Boolean(sheet))],
                        files: [],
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
            data: { dice: emptyDice() as unknown as InputJsonValue, trained: [], respecs: sheet.respecs + 1 },
        });
        return { ok: true };
    }

    private async replySheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction | MessageComponentInteraction,
        discordId: string,
        message?: Message,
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
        const payload = sheetPayload(client, user, sheet, sheetIds, 0, canTrain, canTrain);
        const body = { embeds: payload.embeds, files: payload.files, components: payload.components };
        const sent =
            message ??
            (interaction.deferred || interaction.replied
                ? await interaction.editReply(body)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message);
        if (message) await interaction.editReply(body);
        if (sent) this.bindSheet(client, interaction, sent as Message, sheetIds, canTrain);
    }

    private bindSheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction | MessageComponentInteraction,
        message: Message,
        ids: SheetIds,
        canTrain: boolean,
    ) {
        let page = 0;
        let pending: RpAttr | null = null;

        const render = async (
            buttonOrSelect: { editReply: (data: object) => Promise<unknown> },
            sheet: NonNullable<Awaited<ReturnType<typeof getSheet>>>,
        ) => {
            await buttonOrSelect.editReply(sheetPayload(client, interaction.user, sheet, ids, page, canTrain, canTrain));
        };

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.prev, ids.next, ids.confirm, ids.cancel],
            time: 120_000,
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
            time: 120_000,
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
