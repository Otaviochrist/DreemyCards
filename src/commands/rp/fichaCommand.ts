import { ChatInputCommandInteraction, MessageFlags } from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectButtons, collectSelect } from "../../controllers/collectorController";
import {
    RP_ATTR_LABEL,
    RP_POSITION_LABEL,
    RP_POSITIONS,
    RP_SKILLS,
    RESPEC_BASE_PRICE,
    starsFromCreationRoll,
    type RpAttr,
    type RpPosition,
    type RpSkillId,
} from "../../config/rp";
import { rollDie } from "../../rp/dice";
import { FICHA_PAGE_COUNT, confirmThirdSlot, sheetPayload, thirdSlotEmbed, trainErrorEmbed } from "../../rp/sheetUi";
import { applyTrainPoint, getSheet } from "../../rp/store";
import { emptyDice } from "../../rp/types";
import { replySceneError } from "../../ui/theme";

function skillChoices() {
    return (Object.keys(RP_SKILLS) as RpSkillId[]).slice(0, 25).map((id) => ({ name: RP_SKILLS[id].name.slice(0, 100), value: id }));
}

type SheetIds = { prev: string; next: string; select: string; confirm: string; cancel: string };

export default class extends Command {
    constructor() {
        super("ficha", "Ficha do RP Dreemy Champions.");
    }

    buildCommand() {
        this.guildOnly()
            .addSubcommand((sub) =>
                sub
                    .setName("criar")
                    .setDescription("Criar sua ficha")
                    .addStringOption((op) =>
                        op
                            .setName("posicao")
                            .setDescription("Posição fixa")
                            .setRequired(true)
                            .addChoices(...RP_POSITIONS.map((pos) => ({ name: RP_POSITION_LABEL[pos], value: pos }))),
                    )
                    .addStringOption((op) =>
                        op
                            .setName("habilidade")
                            .setDescription("Habilidade inicial")
                            .setRequired(true)
                            .addChoices(...skillChoices()),
                    ),
            )
            .addSubcommand((sub) => sub.setName("ver").setDescription("Ver sua ficha"))
            .addSubcommand((sub) => sub.setName("redistribuir").setDescription("Zerar treinos (1ª vez grátis)"))
            .addSubcommand((sub) =>
                sub
                    .setName("treinar")
                    .setDescription("Gastar 1 ponto num atributo")
                    .addStringOption((op) =>
                        op
                            .setName("atributo")
                            .setDescription("Atributo")
                            .setRequired(true)
                            .addChoices(
                                ...(Object.keys(RP_ATTR_LABEL) as RpAttr[]).map((attr) => ({
                                    name: RP_ATTR_LABEL[attr],
                                    value: attr,
                                })),
                            ),
                    ),
            );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sub = interaction.options.getSubcommand();
        if (sub === "criar") return this.create(client, interaction);
        if (sub === "treinar") return this.train(client, interaction);
        if (sub === "redistribuir") return this.respec(client, interaction);
        return this.view(client, interaction);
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

    private async replySheet(client: DreemyClient, interaction: ChatInputCommandInteraction, discordId: string) {
        const sheet = await getSheet(client, discordId);
        if (!sheet) {
            return replySceneError(interaction, {
                title: "Sem ficha",
                cause: "Não há ficha neste Discord.",
                command: "/ficha criar",
            });
        }
        const user = interaction.user.id === discordId ? interaction.user : await client.users.fetch(discordId);
        const ids = this.ids();
        const canTrain = interaction.user.id === discordId;
        const payload = sheetPayload(client, user, sheet, ids, 0, canTrain, canTrain);
        const body = { embeds: payload.embeds, files: payload.files, components: payload.components };
        const message =
            interaction.deferred || interaction.replied
                ? await interaction.editReply(body)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message;
        if (message) this.bindSheet(client, interaction, message, ids, canTrain);
    }

    private bindSheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction,
        message: import("discord.js").Message,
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
                await interaction.editReply({ components: [] }).catch(() => undefined);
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

    private async create(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const existing = await getSheet(client, interaction.user.id);
        if (existing) {
            return replySceneError(interaction, {
                title: "Ficha já existe",
                cause: "Você já tem ficha neste Discord.",
                command: "/ficha ver",
            });
        }
        const position = interaction.options.getString("posicao", true) as RpPosition;
        const skillId = interaction.options.getString("habilidade", true) as RpSkillId;
        const fintas = starsFromCreationRoll(rollDie(12));
        await client.prisma.dreemyrp_sheets.create({
            data: {
                discordId: interaction.user.id,
                position,
                dice: emptyDice() as unknown as InputJsonValue,
                fintas,
                skillId,
                trained: [],
            },
        });
        return this.replySheet(client, interaction, interaction.user.id);
    }

    private async view(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        return this.replySheet(client, interaction, interaction.user.id);
    }

    private async train(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) {
            return replySceneError(interaction, {
                title: "Sem ficha",
                cause: "Não há ficha neste Discord.",
                command: "/ficha criar",
            });
        }
        const attr = interaction.options.getString("atributo", true) as RpAttr;
        const result = await applyTrainPoint(client, sheet, attr, false);
        if (!result.ok && result.needsConfirm) {
            const ids = this.ids();
            const message = await interaction.reply({
                embeds: [thirdSlotEmbed(result.needsConfirm)],
                components: [confirmThirdSlot(ids.confirm, ids.cancel)],
                withResponse: true,
            });
            const sent = message.resource?.message;
            if (sent) this.bindSheet(client, interaction, sent, ids, true);
            return;
        }
        if (!result.ok) {
            return replySceneError(interaction, { title: "Treino bloqueado", cause: result.error, command: "/ficha treinar" });
        }
        return this.replySheet(client, interaction, interaction.user.id);
    }

    private async respec(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) {
            return replySceneError(interaction, {
                title: "Sem ficha",
                cause: "Não há ficha neste Discord.",
                command: "/ficha criar",
            });
        }
        if (sheet.respecs >= 1) {
            const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
            const price = RESPEC_BASE_PRICE * 2n ** BigInt(sheet.respecs - 1);
            if (!user || user.money < price) {
                return replySceneError(interaction, {
                    title: "Saldo insuficiente",
                    cause: "Não dá para redistribuir de novo sem euros no DreemyCards.",
                    command: "/ficha redistribuir",
                });
            }
            await client.prisma.dreemycards_users.update({ where: { id: user.id }, data: { money: user.money - price } });
        }
        await client.prisma.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: { dice: emptyDice() as unknown as InputJsonValue, trained: [], respecs: sheet.respecs + 1 },
        });
        return this.replySheet(client, interaction, interaction.user.id);
    }
}
