import {
    ActionRowBuilder,
    AutocompleteInteraction,
    ButtonBuilder,
    ButtonStyle,
    ChatInputCommandInteraction,
    EmbedBuilder,
    MessageFlags,
} from "discord.js";
import { randomUUID } from "node:crypto";
import { walletBalance } from "../../economy/wallet";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { RARITY_LABEL, SHOP_BLOCKED_NAMES } from "../../config/economy";
import { collectButtons } from "../../controllers/collectorController";
import { buyPlayer, sellPlayer, type EconomyFailure } from "../../controllers/economyManager";
import {
    calculatePlayer,
    findPlayer,
    normalizeName,
    ownedPlayers,
    resolvePlayerPosition,
    searchPlayers,
} from "../../controllers/playersManager";
import { lineupHasPlayer, normalizeLineup } from "../../controllers/formationController";
import type { Player } from "../../types/player";
import { MESSAGES, RARITY_COLORS, COLORS, brandFooter, denyText, formatMoney, replyError } from "../../ui/theme";

type Action = "action_mostrar" | "action_comprar" | "action_vender";

function isShopBlocked(player: Player): boolean {
    return SHOP_BLOCKED_NAMES.has(normalizeName(player.nome));
}

function shopEmbed(client: DreemyClient, player: Player, lines: string[]): EmbedBuilder {
    const buy = calculatePlayer(player, "compra");
    const sell = calculatePlayer(player, "venda");
    const prices = isShopBlocked(player)
        ? `Venda: **${sell.format}**\nEsta carta não está à venda: obtenha em packs ou no \`/obter\`.`
        : `Compra: **${buy.format}**\nVenda: **${sell.format}**`;
    return new EmbedBuilder()
        .setTitle(`${player.nome} · ${player.overall}`)
        .setColor(RARITY_COLORS[player.raridade] ?? COLORS.brand)
        .setDescription(
            [
                `${RARITY_LABEL[player.raridade] ?? player.raridade} · ${resolvePlayerPosition(player)} · ${player.pais}`,
                `Habilidade **${player.habilidade}** · ID \`${player.id}\``,
                "",
                prices,
                ...(lines.length ? ["", ...lines] : []),
            ].join("\n"),
        )
        .setImage(player.foto_card || null)
        .setFooter(brandFooter(client, "Loja"));
}

export default class extends Command {
    constructor() {
        super("shop", "Veja, compre e venda jogadores.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly()
            .addStringOption((option) =>
                option
                    .setName("action")
                    .setDescription("O que deseja fazer")
                    .setRequired(true)
                    .addChoices(
                        { name: "mostrar", value: "action_mostrar" },
                        { name: "comprar", value: "action_comprar" },
                        { name: "vender", value: "action_vender" },
                    ),
            )
            .addStringOption((option) =>
                option.setName("jogador").setDescription("Nome ou ID do jogador").setRequired(true).setAutocomplete(true),
            );
    }

    override async handleAutocomplete(client: DreemyClient, interaction: AutocompleteInteraction) {
        const query = interaction.options.getFocused();
        let pool = client.catalog.all;
        if (interaction.options.getString("action") === "action_vender") {
            const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }, select: { elenco: true } });
            pool = ownedPlayers(client.catalog, user?.elenco ?? []);
        }
        await interaction.respond(
            searchPlayers(pool, query).map((player) => ({
                name: `${player.nome} · ${player.overall} · ${resolvePlayerPosition(player)}`.slice(0, 100),
                value: player.id,
            })),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
        if (!user) return replyError(interaction, MESSAGES.notRegistered);
        const balance = await walletBalance(client.prisma, interaction.user.id);
        const action = interaction.options.getString("action", true) as Action;
        const player = findPlayer(client.catalog, interaction.options.getString("jogador", true));
        if (!player) return replyError(interaction, "Jogador não encontrado. Use as sugestões do campo ou o ID do `/elenco`.");

        const buy = calculatePlayer(player, "compra");
        const sell = calculatePlayer(player, "venda");
        const owned = user.elenco.includes(player.id);

        if (action === "action_mostrar") {
            const lines = [owned ? "✅ Você possui esta carta." : ""];
            if (!owned && !isShopBlocked(player) && balance < BigInt(buy.value)) {
                lines.push(`Faltam **${formatMoney(BigInt(buy.value) - balance)}** para comprar.`);
            }
            return interaction.reply({ embeds: [shopEmbed(client, player, lines.filter(Boolean))] });
        }

        if (action === "action_comprar") {
            if (isShopBlocked(player)) return replyError(interaction, "Esta carta não está à venda na loja.");
            if (owned) return replyError(interaction, "Você já possui este jogador no elenco.");
            if (balance < BigInt(buy.value)) {
                return replyError(interaction, `Saldo insuficiente: faltam ${formatMoney(BigInt(buy.value) - balance)}.`);
            }
        }
        if (action === "action_vender") {
            if (!owned) return replyError(interaction, "Você não possui este jogador no elenco.");
            if (lineupHasPlayer(normalizeLineup(user.jogadores), player.id)) {
                return replyError(interaction, "Você não pode vender um jogador que está escalado no seu time ativo.");
            }
        }

        const selling = action === "action_vender";
        const confirmId = randomUUID();
        const cancelId = randomUUID();
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
                .setCustomId(confirmId)
                .setLabel(selling ? `Vender por ${sell.format}` : `Comprar por ${buy.format}`)
                .setStyle(selling ? ButtonStyle.Danger : ButtonStyle.Success),
            new ButtonBuilder().setCustomId(cancelId).setLabel("Cancelar").setStyle(ButtonStyle.Secondary),
        );
        const prompt = selling
            ? "Confirme a venda. A carta sai do elenco e da escalação."
            : `Confirme a compra. Saldo depois: **${formatMoney(balance - BigInt(buy.value))}**.`;
        const response = await interaction.reply({
            embeds: [shopEmbed(client, player, [prompt])],
            components: [row],
            flags: MessageFlags.Ephemeral,
            withResponse: true,
        });
        const message = response.resource?.message;
        if (!message) return;

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [confirmId, cancelId],
            time: 60_000,
            onCollect: async (button) => {
                if (button.customId === cancelId) {
                    await button.editReply({ content: "Operação cancelada.", embeds: [], components: [] });
                    return;
                }
                const result = selling
                    ? await sellPlayer(client, interaction.user.id, player.id, sell.value)
                    : await buyPlayer(client, interaction.user.id, player.id, buy.value);
                if (result.ok === false) {
                    const reasons: Record<EconomyFailure, string> = {
                        not_found: MESSAGES.notRegistered,
                        insufficient_funds: "Saldo insuficiente.",
                        already_owned: "Você já possui este jogador no elenco.",
                        not_owned: "Este jogador já não está no seu elenco.",
                        conflict: "Outra operação estava em andamento. Tente de novo.",
                    };
                    await button.editReply({ content: denyText(reasons[result.reason]), embeds: [], components: [] });
                    return;
                }
                const done = selling ? `Vendido por **${sell.format}**.` : "Comprado! A carta já está no seu elenco.";
                await button.editReply({ embeds: [shopEmbed(client, player, [`✅ ${done}`])], components: [] });
            },
            onEnd: async (_collected, reason) => {
                if (reason === "time") await interaction.editReply({ components: [] });
            },
        });
    }
}
