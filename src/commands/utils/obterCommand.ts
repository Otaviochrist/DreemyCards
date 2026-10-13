import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { OBTER, RARITY_LABEL } from "../../config/economy";
import { collectButtons } from "../../controllers/collectorController";
import { awardCardsWithStatus, sellPlayer } from "../../controllers/economyManager";
import { calculatePlayer, generatePlayers, resolvePlayerPosition } from "../../controllers/playersManager";
import { formatCooldown, moneyDots } from "../../controllers/packUi";
import type { Player } from "../../types/player";
import { COLORS, MESSAGES, RARITY_COLORS, brandFooter, replyError, sceneErrorEmbed } from "../../ui/theme";

function cardEmbed(
    client: DreemyClient,
    player: Player,
    extra: string[] = [],
    color?: number,
    footerSuffix = "Obter",
    duplicate = false,
): EmbedBuilder {
    const rarity = RARITY_LABEL[player.raridade] ?? player.raridade;
    const pos = resolvePlayerPosition(player);
    const emoji = { gk: "🧤", zag: "🛡️", mc: "🎯", p: "⚡", ca: "⚽" }[player.pos] ?? "⚽";
    return new EmbedBuilder()
        .setTitle(`*ılıl﹑ㆍ❝${player.nome} \`${emoji}\`﹒ ${player.overall} OVRㆍ ❞ㆍ*`)
        .setColor(color ?? RARITY_COLORS[player.raridade] ?? COLORS.win)
        .setDescription(
            [
                `> *╰┈➤ ・Estatísticas gerais: ${player.habilidade} de habilidade · ${pos}*`,
                "> ㅤ",
                `> *╰┈➤ ・Repetida: ${duplicate ? "Sim" : "Não"}*`,
                "> ㅤ",
                `> *╰┈➤ ・Raridade: ${rarity}*`,
                ...(extra.length ? ["> ㅤ", ...extra.map((line) => `> *${line}*`)] : []),
            ].join("\n"),
        )
        .setImage(player.foto_card || null)
        .setFooter(brandFooter(client, footerSuffix));
}

export default class extends Command {
    constructor() {
        super("obter", "Obtenha uma carta aleatória (a cada 1 hora).", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
        if (!user) return replyError(interaction, MESSAGES.notRegistered);

        const [player] = generatePlayers(client.catalog, OBTER.chances, 1);
        if (!player) return replyError(interaction, MESSAGES.generic);

        const sell = calculatePlayer(player, "venda");
        await interaction.deferReply();
        const reward = await awardCardsWithStatus(client, interaction.user.id, [{ id: player.id, resaleValue: sell.value }], 0, {
            field: "obterCooldown",
            durationMs: OBTER.cooldownMs,
        });
        if (!reward.ok) {
            const cause =
                reward.reason === "cooldown"
                    ? `Disponível em ${formatCooldown(Number(reward.availableAt ?? 0n) - Date.now())}.`
                    : reward.reason === "conflict"
                      ? "Outra operação estava em andamento. Tente novamente."
                      : MESSAGES.generic;
            return interaction.editReply({
                embeds: [sceneErrorEmbed({ title: "Obter bloqueado", cause, command: "/obter" })],
            });
        }

        if (reward.duplicates.has(player.id)) {
            return interaction.editReply({
                embeds: [
                    cardEmbed(client, player, [`Repetida · vendida por **${moneyDots(sell.value)}**.`], COLORS.warning, "Obter", true),
                ],
            });
        }

        const saveId = randomUUID();
        const sellId = randomUUID();
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(saveId).setLabel("Manter no elenco").setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(sellId)
                .setLabel(`Vender por ${moneyDots(sell.value)}`)
                .setStyle(ButtonStyle.Secondary),
        );
        const seconds = OBTER.decisionTimeoutMs / 1000;
        const message = await interaction.editReply({
            embeds: [
                cardEmbed(
                    client,
                    player,
                    ["Carta salva no elenco.", `Venda **${moneyDots(sell.value)}**`],
                    undefined,
                    `Obter · ${seconds}s para decidir`,
                ),
            ],
            components: [row],
        });

        let settled = false;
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
                    await button.editReply({
                        embeds: [cardEmbed(client, player, ["Ficou no seu elenco."], COLORS.success)],
                        components: [],
                    });
                    return;
                }
                const result = await sellPlayer(client, interaction.user.id, player.id, sell.value);
                if (!result.ok) {
                    const cause =
                        result.reason === "not_owned"
                            ? "Esta carta já não está no seu elenco."
                            : "Não foi possível vender a carta. Ela continua no seu elenco; use `/shop vender` para tentar novamente.";
                    await button.editReply({ embeds: [cardEmbed(client, player, [cause], COLORS.warning)], components: [] });
                    return;
                }
                await button.editReply({
                    embeds: [cardEmbed(client, player, [`Vendida por **${moneyDots(sell.value)}**.`], COLORS.success)],
                    components: [],
                });
            },
            onEnd: async (_collected, reason) => {
                if (reason !== "time" || settled) return;
                settled = true;
                await interaction.editReply({
                    embeds: [cardEmbed(client, player, ["Ficou no seu elenco."], COLORS.success)],
                    components: [],
                });
            },
        });
    }
}
