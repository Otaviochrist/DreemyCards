import { randomUUID } from "node:crypto";
import {
    MessageFlags,
    type ChatInputCommandInteraction,
    type Message,
    type MessageComponentInteraction,
    type ModalMessageModalSubmitInteraction,
} from "discord.js";
import type DreemyClient from "../client";
import { collectButtons, collectSelect } from "../controllers/collectorController";
import { RP_ATTRS } from "../config/rp";
import { replySceneError } from "../ui/theme";
import { FICHA_PAGE_COUNT, confirmThirdSlot, sheetPayload, thirdSlotEmbed, trainErrorEmbed } from "./sheetUi";
import { applyTrainPoint, getSheet } from "./store";

type SheetIds = {
    prev: string;
    next: string;
    select: string;
    confirm: string;
    cancel: string;
};

type SheetSource = ChatInputCommandInteraction | MessageComponentInteraction | ModalMessageModalSubmitInteraction;

function newSheetIds(): SheetIds {
    return { prev: randomUUID(), next: randomUUID(), select: randomUUID(), confirm: randomUUID(), cancel: randomUUID() };
}

/** Mostra a ficha (com paginação e atribuição de treino) em uma mensagem nova ou na do painel. */
export async function replySheetView(
    client: DreemyClient,
    interaction: SheetSource,
    discordId: string,
    message?: Message,
    showNextStep = false,
    showTrainingPrompt = false,
) {
    const sheet = await getSheet(client, discordId);
    if (!sheet) {
        if (interaction.isChatInputCommand()) {
            return replySceneError(interaction, { title: "Sem ficha", cause: "Não há ficha neste Discord.", command: "/ficha" });
        }
        await interaction.followUp({ embeds: [trainErrorEmbed("Não há ficha neste Discord.")], flags: MessageFlags.Ephemeral });
        return;
    }
    const user = interaction.user.id === discordId ? interaction.user : await client.users.fetch(discordId);
    const sheetIds = newSheetIds();
    const canTrain = interaction.user.id === discordId;
    const payload = sheetPayload(client, user, sheet, sheetIds, 0, canTrain, canTrain, showNextStep, showTrainingPrompt);
    const body = { embeds: payload.embeds, files: payload.files, components: payload.components };
    const editBody = { ...body, content: "", attachments: [] };
    const sent =
        message ??
        (interaction.deferred || interaction.replied
            ? await interaction.editReply(editBody)
            : (await interaction.reply({ ...body, withResponse: true })).resource?.message);
    if (message) await interaction.editReply(editBody);
    if (sent) bindSheet(client, interaction, sent as Message, sheetIds, canTrain, showNextStep, showTrainingPrompt);
}

function bindSheet(
    client: DreemyClient,
    interaction: SheetSource,
    message: Message,
    ids: SheetIds,
    canTrain: boolean,
    showNextStep: boolean,
    showTrainingPrompt: boolean,
) {
    let page = 0;
    let pending: (typeof RP_ATTRS)[number] | null = null;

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
            const attr = RP_ATTRS.find((candidate) => candidate === select.values[0]);
            if (!attr) return;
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
