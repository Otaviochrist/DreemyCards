import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { OBTER, RARITY_LABEL } from "../../config/economy";
import { collectButtons } from "../../controllers/collectorController";
import { addMoney, awardCards, claimCooldown } from "../../controllers/economyManager";
import { calculatePlayer, generatePlayers, resolvePlayerPosition } from "../../controllers/playersManager";
import { formatCooldown } from "../../controllers/packUi";
import type { Player } from "../../types/player";
import { COLORS, MESSAGES, RARITY_COLORS, brandFooter, replyError } from "../../ui/theme";

function cardEmbed(client: DreemyClient, player: Player, extra: string[] = [], color?: number, footerSuffix = "Obter"): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(`${player.nome} · ${player.overall}`)
        .setColor(color ?? RARITY_COLORS[player.raridade] ?? COLORS.brand)
        .setDescription(
            [
                `${RARITY_LABEL[player.raridade] ?? player.raridade} · ${resolvePlayerPosition(player)} · ${player.pais}`,
                `Habilidade **${player.habilidade}** · ID \`${player.id}\``,
                ...(extra.length ? ["", ...extra] : []),
            ].join("\n"),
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
            return replyError(interaction, `Você está em cooldown. Disponível em ${formatCooldown(remaining)}.`);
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
            new ButtonBuilder().setCustomId(sellId).setLabel(`Vender por ${sell.format}`).setStyle(ButtonStyle.Secondary),
        );
        const seconds = OBTER.decisionTimeoutMs / 1000;
        const offerNotes = [`Venda **${sell.format}**`, ...(alreadyOwned ? ["Já tens esta carta: salvar vende automaticamente."] : [])];
        const response = await interaction.reply({
            embeds: [cardEmbed(client, player, offerNotes, undefined, `Obter · ${seconds}s sem escolha, guarda`)],
            components: [row],
            withResponse: true,
        });
        const message = response.resource?.message;
        if (!message) return;

        const save = async () => {
            const result = await awardCards(client, interaction.user.id, [{ id: player.id, resaleValue: sell.value }]);
            const duplicate = result?.duplicates.has(player.id) ?? false;
            return duplicate
                ? cardEmbed(client, player, [`Repetida · vendida por **${sell.format}**.`], COLORS.warning)
                : cardEmbed(client, player, ["Entrou na sua coleção."], COLORS.success);
        };

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [saveId, sellId],
            time: OBTER.decisionTimeoutMs,
            onCollect: async (button) => {
                if (button.customId === saveId) {
                    await button.editReply({ embeds: [await save()], components: [] });
                    return;
                }
                await addMoney(client, interaction.user.id, sell.value);
                await button.editReply({
                    embeds: [cardEmbed(client, player, [`Vendida por **${sell.format}**.`], COLORS.success)],
                    components: [],
                });
            },
            onEnd: async (_collected, reason) => {
                if (reason !== "time") return;
                await interaction.editReply({ embeds: [await save()], components: [] });
            },
        });
    }
}
