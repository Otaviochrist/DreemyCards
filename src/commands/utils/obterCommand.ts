import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { OBTER, RARITY_LABEL } from "../../config/economy";
import { collectButtons } from "../../controllers/collectorController";
import { addMoney, awardCards, claimCooldown } from "../../controllers/economyManager";
import { calculatePlayer, generatePlayers, resolvePlayerPosition } from "../../controllers/playersManager";
import { formatCooldown, euroDots, PACK_RULE } from "../../controllers/packUi";
import type { Player } from "../../types/player";
import { COLORS, MESSAGES, RARITY_COLORS, brandFooter, replyError, sceneBody, sceneErrorEmbed } from "../../ui/theme";

function cardEmbed(client: DreemyClient, player: Player, extra: string[] = [], color?: number, footerSuffix = "Obter"): EmbedBuilder {
    const rarity = RARITY_LABEL[player.raridade] ?? player.raridade;
    const pos = resolvePlayerPosition(player);
    return new EmbedBuilder()
        .setTitle("﹑◟`🎴`﹒Obter - DreemyCards﹐﹢")
        .setColor(color ?? RARITY_COLORS[player.raridade] ?? COLORS.win)
        .setDescription(
            `${PACK_RULE}\n\n*_ ${player.nome} · ${rarity} · ${player.overall} OVR _*\n\n${sceneBody(
                `${player.nome} entra para a coleção.`,
                [`${pos} · ${player.pais}`, ...extra],
            )}\n\n${PACK_RULE}`,
        )
        .setImage(player.foto_card || null)
        .setFooter(brandFooter(client, footerSuffix));
}

export default class extends Command {
    constructor() {
        super("obter", "Obtenha uma carta aleatória (a cada 30 minutos).", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
        if (!user) return replyError(interaction, MESSAGES.notRegistered);

        const [player] = generatePlayers(client.catalog, OBTER.chances, 1);
        if (!player) return replyError(interaction, MESSAGES.generic);

        if (!(await claimCooldown(client, interaction.user.id, "obterCooldown", OBTER.cooldownMs))) {
            const remaining = Number(user.obterCooldown) - Date.now();
            return interaction.reply({
                embeds: [
                    sceneErrorEmbed({ title: "Obter bloqueado", cause: `Disponível em ${formatCooldown(remaining)}.`, command: "/obter" }),
                ],
            });
        }

        const sell = calculatePlayer(player, "venda");
        const alreadyOwned = user.elenco.includes(player.id);
        const saveId = randomUUID();
        const sellId = randomUUID();
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
                .setCustomId(saveId)
                .setLabel(alreadyOwned ? "Salvar (repetida)" : "Salvar no elenco")
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(sellId)
                .setLabel(`Vender por ${euroDots(sell.value)}`)
                .setStyle(ButtonStyle.Secondary),
        );
        const seconds = OBTER.decisionTimeoutMs / 1000;
        const offerNotes = [
            `Venda **${euroDots(sell.value)}**`,
            ...(alreadyOwned ? ["Já tens esta carta: salvar vende automaticamente."] : []),
        ];
        const response = await interaction.reply({
            embeds: [cardEmbed(client, player, offerNotes, undefined, `Obter · ${seconds}s para decidir`)],
            components: [row],
            withResponse: true,
        });
        const message = response.resource?.message;
        if (!message) return;

        let settled = false;
        const save = async () => {
            const result = await awardCards(client, interaction.user.id, [{ id: player.id, resaleValue: sell.value }]);
            const duplicate = result?.duplicates.has(player.id) ?? false;
            return duplicate
                ? cardEmbed(client, player, [`Repetida · vendida por **${euroDots(sell.value)}**.`], COLORS.warning)
                : cardEmbed(client, player, ["Entrou na sua coleção."], COLORS.success);
        };

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [saveId, sellId],
            time: OBTER.decisionTimeoutMs,
            onCollect: async (button) => {
                if (settled) return;
                settled = true;
                if (button.customId === saveId) {
                    await button.editReply({ embeds: [await save()], components: [] });
                    return;
                }
                await addMoney(client, interaction.user.id, sell.value);
                await button.editReply({
                    embeds: [cardEmbed(client, player, [`Vendida por **${euroDots(sell.value)}**.`], COLORS.success)],
                    components: [],
                });
            },
            onEnd: async (_collected, reason) => {
                if (reason !== "time" || settled) return;
                settled = true;
                await interaction.editReply({ embeds: [await save()], components: [] });
            },
        });
    }
}
