import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { RARITY_LABEL } from "../../config/economy";
import { collectButtons } from "../../controllers/collectorController";
import { POSITION_NAMES } from "../../controllers/formationController";
import { calculatePlayer, ownedPlayers } from "../../controllers/playersManager";
import { RARIDADES, type Player, type Posicao, type Raridade } from "../../types/player";
import { COLORS, MESSAGES, brandFooter, replyError } from "../../ui/theme";
import { moneyDots, PACK_RULE } from "../../controllers/packUi";

const PAGE_SIZE = 8;

export default class extends Command {
    constructor() {
        super("elenco", "Veja as cartas do seu elenco.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly()
            .addIntegerOption((option) => option.setName("pagina").setDescription("Página inicial").setMinValue(1))
            .addStringOption((option) =>
                option
                    .setName("posicao")
                    .setDescription("Filtrar por posição")
                    .addChoices(...(Object.entries(POSITION_NAMES) as Array<[Posicao, string]>).map(([value, name]) => ({ name, value }))),
            )
            .addStringOption((option) =>
                option
                    .setName("raridade")
                    .setDescription("Filtrar por raridade")
                    .addChoices(...RARIDADES.map((value) => ({ name: RARITY_LABEL[value], value }))),
            );
    }

    pageEmbed(client: DreemyClient, team: { timeSigla: string; timeName: string }, players: Player[], page: number, filterLabel: string) {
        const totalPages = Math.max(1, Math.ceil(players.length / PAGE_SIZE));
        const lines = players
            .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
            .map(
                (player) =>
                    `${player.nome} · ${player.overall} OVR · ${RARITY_LABEL[player.raridade] ?? player.raridade} · ${moneyDots(calculatePlayer(player, "compra").value)}`,
            );
        return new EmbedBuilder()
            .setTitle("﹑◟`📋`﹒Elenco - DreemyCards﹐﹢")
            .setColor(COLORS.neutral)
            .setDescription(
                `${PACK_RULE}\n\n**[${team.timeSigla}] ${team.timeName}** · ${players.length} cartas${filterLabel} · ${page}/${totalPages}\n\n*_ ${lines.join("\n")}\n_*\n\n${PACK_RULE}`,
            )
            .setFooter(brandFooter(client, "Venda com /shop vender"));
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
        if (!user) return replyError(interaction, MESSAGES.notRegistered);

        const position = interaction.options.getString("posicao") as Posicao | null;
        const rarity = interaction.options.getString("raridade") as Raridade | null;
        const players = ownedPlayers(client.catalog, user.elenco)
            .filter((player) => !position || player.pos === position)
            .filter((player) => !rarity || player.raridade === rarity)
            .sort((a, b) => Number(b.overall) - Number(a.overall));
        if (players.length === 0) {
            return replyError(
                interaction,
                position || rarity
                    ? "Nenhuma carta do seu elenco corresponde a esse filtro."
                    : "Seu elenco está vazio. Abra o pack diário com `/pack` ou use `/obter`.",
            );
        }

        const filters = [position && POSITION_NAMES[position], rarity && RARITY_LABEL[rarity]].filter(Boolean);
        const filterLabel = filters.length ? ` · ${filters.join(", ")}` : "";
        const totalPages = Math.ceil(players.length / PAGE_SIZE);
        let page = Math.min(interaction.options.getInteger("pagina") ?? 1, totalPages);

        const prevId = randomUUID();
        const nextId = randomUUID();
        const buttons = () =>
            new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder()
                    .setCustomId(prevId)
                    .setLabel("Anterior")
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(page <= 1),
                new ButtonBuilder()
                    .setCustomId(nextId)
                    .setLabel("Próxima")
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(page >= totalPages),
            );
        const render = () => ({
            embeds: [this.pageEmbed(client, user, players, page, filterLabel)],
            components: totalPages > 1 ? [buttons()] : [],
        });

        const response = await interaction.reply({ ...render(), withResponse: true });
        const message = response.resource?.message;
        if (!message || totalPages <= 1) return;

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [prevId, nextId],
            time: 120_000,
            multiple: true,
            onCollect: async (button) => {
                page = button.customId === nextId ? Math.min(page + 1, totalPages) : Math.max(page - 1, 1);
                await button.editReply(render());
            },
            onEnd: async () => {
                await interaction.editReply({ components: [] });
            },
        });
    }
}
