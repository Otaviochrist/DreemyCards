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
import { confirmThirdSlot, sheetEmbed, thirdSlotEmbed, trainButton, trainSelect } from "../../rp/sheetUi";
import { applyTrainPoint, getSheet } from "../../rp/store";
import { emptyDice } from "../../rp/types";
import { replyError } from "../../ui/theme";

function skillChoices() {
    return (Object.keys(RP_SKILLS) as RpSkillId[]).slice(0, 25).map((id) => ({ name: RP_SKILLS[id].name.slice(0, 100), value: id }));
}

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

    private async replySheet(client: DreemyClient, interaction: ChatInputCommandInteraction, discordId: string) {
        const sheet = await getSheet(client, discordId);
        if (!sheet) return replyError(interaction, "Crie a ficha com `/ficha criar`.");
        const user = interaction.user.id === discordId ? interaction.user : await client.users.fetch(discordId);
        const ids = { train: randomUUID(), select: randomUUID(), confirm: randomUUID(), cancel: randomUUID() };
        const components = sheet.xp >= 1 && interaction.user.id === discordId ? [trainButton(ids.train)] : [];
        const embed = sheetEmbed(client, user, sheet);
        const message =
            interaction.deferred || interaction.replied
                ? await interaction.editReply({ embeds: [embed], components })
                : (await interaction.reply({ embeds: [embed], components, withResponse: true })).resource?.message;
        if (message && components.length > 0) this.bindTrain(client, interaction, message, ids);
    }

    private bindTrain(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction,
        message: import("discord.js").Message,
        ids: { train: string; select: string; confirm: string; cancel: string },
    ) {
        let pending: RpAttr | null = null;
        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.train, ids.confirm, ids.cancel],
            time: 120_000,
            multiple: true,
            onCollect: async (button) => {
                const sheet = await getSheet(client, interaction.user.id);
                if (!sheet) return;
                if (button.customId === ids.train) {
                    const select = trainSelect(ids.select, sheet);
                    if (select.components[0].options.length === 0) {
                        await button.followUp({ content: "Nada para treinar (tudo em d17).", flags: MessageFlags.Ephemeral });
                        return;
                    }
                    await button.editReply({ components: [select] });
                    return;
                }
                if (button.customId === ids.cancel) {
                    pending = null;
                    await button.editReply({
                        embeds: [sheetEmbed(client, interaction.user, sheet)],
                        components: sheet.xp >= 1 ? [trainButton(ids.train)] : [],
                    });
                    return;
                }
                if (button.customId === ids.confirm && pending) {
                    const result = await applyTrainPoint(client, sheet, pending, true);
                    pending = null;
                    if (!result.ok) {
                        await button.followUp({ content: result.error, flags: MessageFlags.Ephemeral });
                        return;
                    }
                    await button.editReply({
                        embeds: [sheetEmbed(client, interaction.user, result.sheet)],
                        components: result.sheet.xp >= 1 ? [trainButton(ids.train)] : [],
                    });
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
                    });
                    return;
                }
                if (!result.ok) {
                    await select.followUp({ content: result.error, flags: MessageFlags.Ephemeral });
                    return;
                }
                await select.editReply({
                    embeds: [sheetEmbed(client, interaction.user, result.sheet)],
                    components: result.sheet.xp >= 1 ? [trainButton(ids.train)] : [],
                });
            },
        });
    }

    private async create(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const existing = await getSheet(client, interaction.user.id);
        if (existing) return replyError(interaction, "Você já tem ficha. Use `/ficha ver`.");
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
        if (!sheet) return replyError(interaction, "Crie a ficha com `/ficha criar`.");
        const attr = interaction.options.getString("atributo", true) as RpAttr;
        const result = await applyTrainPoint(client, sheet, attr, false);
        if (!result.ok && result.needsConfirm) {
            const ids = { train: randomUUID(), select: randomUUID(), confirm: randomUUID(), cancel: randomUUID() };
            const message = await interaction.reply({
                embeds: [thirdSlotEmbed(result.needsConfirm)],
                components: [confirmThirdSlot(ids.confirm, ids.cancel)],
                withResponse: true,
            });
            const sent = message.resource?.message;
            if (sent) this.bindTrain(client, interaction, sent, ids);
            return;
        }
        if (!result.ok) return replyError(interaction, result.error);
        return this.replySheet(client, interaction, interaction.user.id);
    }

    private async respec(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) return replyError(interaction, "Crie a ficha com `/ficha criar`.");
        if (sheet.respecs >= 1) {
            const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
            const price = RESPEC_BASE_PRICE * 2n ** BigInt(sheet.respecs - 1);
            if (!user || user.money < price) return replyError(interaction, "Saldo insuficiente no DreemyCards para redistribuir de novo.");
            await client.prisma.dreemycards_users.update({ where: { id: user.id }, data: { money: user.money - price } });
        }
        await client.prisma.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: { dice: emptyDice() as unknown as InputJsonValue, trained: [], respecs: sheet.respecs + 1 },
        });
        return this.replySheet(client, interaction, interaction.user.id);
    }
}
