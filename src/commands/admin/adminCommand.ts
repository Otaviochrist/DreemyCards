import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags, PermissionFlagsBits } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { ADMIN_MONEY_MAX } from "../../config/economy";
import { clearPlayerFromLineup } from "../../controllers/economyManager";
import { formatMatchLine, listMatchesForUser, listRecentMatches } from "../../controllers/matchHistory";
import { audit } from "../../security/audit";
import { isAdminInteraction, isDiscordSnowflake } from "../../security/authorization";
import { COLORS, MESSAGES, brandFooter, denyText, formatMoney, okText } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("admin", "Funções de administrador do DreemyCards", [PermissionFlagsBits.Administrator]);
    }

    buildCommand() {
        this.guildOnly()
            .addSubcommand((sub) =>
                sub
                    .setName("blacklist")
                    .setDescription("Adicionar ou remover usuários da blacklist")
                    .addStringOption((op) => op.setName("blacklist_id").setDescription("ID do usuário").setRequired(true))
                    .addBooleanOption((op) =>
                        op.setName("blacklist_boolean").setDescription("true adiciona, false remove").setRequired(true),
                    ),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("money")
                    .setDescription("Adicionar ou remover dinheiro de um usuário")
                    .addStringOption((op) => op.setName("money_id").setDescription("ID do usuário").setRequired(true))
                    .addStringOption((op) =>
                        op
                            .setName("money_choice")
                            .setDescription("Adicionar ou remover")
                            .setRequired(true)
                            .addChoices(
                                { name: "Adicionar dinheiro", value: "add-money" },
                                { name: "Remover dinheiro", value: "remove-money" },
                            ),
                    )
                    .addIntegerOption((op) =>
                        op
                            .setName("money_amount")
                            .setDescription("Quantidade")
                            .setRequired(true)
                            .setMinValue(1)
                            .setMaxValue(ADMIN_MONEY_MAX),
                    ),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("player")
                    .setDescription("Adicionar ou remover cartas do elenco de um usuário")
                    .addStringOption((op) => op.setName("player_id").setDescription("ID do usuário").setRequired(true))
                    .addStringOption((op) =>
                        op
                            .setName("player_choice")
                            .setDescription("Adicionar ou remover")
                            .setRequired(true)
                            .addChoices(
                                { name: "Adicionar jogador", value: "add-player" },
                                { name: "Remover jogador", value: "remove-player" },
                            ),
                    )
                    .addStringOption((op) => op.setName("player_rid").setDescription("ID da carta").setRequired(true)),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("partida_remover")
                    .setDescription("Remover uma partida do histórico")
                    .addStringOption((op) => op.setName("partida_id").setDescription("ID da partida (uuid)").setRequired(true)),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("partida_resetar")
                    .setDescription("Apagar o histórico de partidas")
                    .addBooleanOption((op) =>
                        op.setName("confirmar").setDescription("Confirme que deseja apagar o histórico").setRequired(true),
                    )
                    .addUserOption((op) => op.setName("usuario").setDescription("Se informado, apaga só as partidas deste usuário")),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("partida_listar")
                    .setDescription("Listar as últimas partidas gravadas")
                    .addUserOption((op) => op.setName("usuario").setDescription("Se informado, lista só as partidas deste usuário")),
            );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const done = (message: string) => interaction.editReply({ content: okText(message) });
        const fail = (message: string) => interaction.editReply({ content: denyText(message) });

        if (!isAdminInteraction(interaction)) {
            return fail("Você não tem permissão para usar este comando neste servidor.");
        }
        const actorId = interaction.user.id;
        const subCommand = interaction.options.getSubcommand();

        try {
            if (subCommand === "blacklist") {
                const targetId = interaction.options.getString("blacklist_id", true).trim();
                if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
                const value = interaction.options.getBoolean("blacklist_boolean", true);
                const updated = await client.prisma.dreemycards_users.updateMany({ where: { id: targetId }, data: { blacklist: value } });
                if (updated.count === 0) return fail("Este usuário não possui um time criado.");
                await audit(client, { actorId, action: value ? "blacklist.add" : "blacklist.remove", targetId });
                return done(value ? "Usuário adicionado à blacklist." : "Usuário removido da blacklist.");
            }

            if (subCommand === "money") {
                const targetId = interaction.options.getString("money_id", true).trim();
                if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
                const action = interaction.options.getString("money_choice", true);
                const amount = BigInt(interaction.options.getInteger("money_amount", true));
                const updated =
                    action === "add-money"
                        ? await client.prisma.dreemycards_users.updateMany({
                              where: { id: targetId },
                              data: { money: { increment: amount } },
                          })
                        : await client.prisma.dreemycards_users.updateMany({
                              where: { id: targetId, money: { gte: amount } },
                              data: { money: { decrement: amount } },
                          });
                if (updated.count === 0) {
                    const exists = await client.prisma.dreemycards_users.count({ where: { id: targetId } });
                    return fail(exists ? "Saldo insuficiente para remover esse valor." : "Este usuário não possui um time criado.");
                }
                await audit(client, {
                    actorId,
                    action: `money.${action === "add-money" ? "add" : "remove"}`,
                    targetId,
                    details: { amount },
                });
                return done(`${action === "add-money" ? "Adicionado" : "Removido"} ${formatMoney(amount)}.`);
            }

            if (subCommand === "player") {
                const targetId = interaction.options.getString("player_id", true).trim();
                if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
                const action = interaction.options.getString("player_choice", true);
                const cardId = interaction.options.getString("player_rid", true).trim();
                const user = await client.prisma.dreemycards_users.findUnique({ where: { id: targetId } });
                if (!user) return fail("Este usuário não possui um time criado.");
                if (!client.catalog.byId.has(cardId)) return fail("Esta ID não existe no catálogo.");

                if (action === "add-player") {
                    if (user.elenco.includes(cardId)) return fail("Este usuário já possui este jogador no elenco.");
                    await client.prisma.dreemycards_users.update({ where: { id: targetId }, data: { elenco: { push: cardId } } });
                } else {
                    if (!user.elenco.includes(cardId)) return fail("Este usuário não possui este jogador no elenco.");
                    await client.prisma.dreemycards_users.update({
                        where: { id: targetId },
                        data: {
                            elenco: user.elenco.filter((id) => id !== cardId),
                            jogadores: clearPlayerFromLineup(user.jogadores, cardId),
                        },
                    });
                }
                await audit(client, {
                    actorId,
                    action: `player.${action === "add-player" ? "add" : "remove"}`,
                    targetId,
                    details: { cardId },
                });
                return done("A ação foi concluída com sucesso.");
            }

            if (subCommand === "partida_remover") {
                const matchId = interaction.options.getString("partida_id", true).trim();
                const deleted = await client.prisma.dreemycards_matches.deleteMany({ where: { uuid: matchId } });
                if (deleted.count === 0) return fail("Não existe partida com esse ID.");
                await audit(client, { actorId, action: "match.remove", details: { matchId } });
                return done(`Partida \`${matchId}\` removida do histórico.`);
            }

            if (subCommand === "partida_resetar") {
                const confirmed = interaction.options.getBoolean("confirmar", true);
                const targetUser = interaction.options.getUser("usuario");
                if (!confirmed) return fail("Marque confirmar como verdadeiro para apagar o histórico.");
                const deleted = await client.prisma.dreemycards_matches.deleteMany({
                    where: targetUser ? { OR: [{ challengerId: targetUser.id }, { opponentId: targetUser.id }] } : {},
                });
                await audit(client, { actorId, action: "match.reset", targetId: targetUser?.id, details: { count: deleted.count } });
                return done(
                    targetUser
                        ? `Histórico de <@${targetUser.id}> apagado (${deleted.count} partida(s)).`
                        : `Histórico de partidas apagado (${deleted.count} partida(s)).`,
                );
            }

            if (subCommand === "partida_listar") {
                const targetUser = interaction.options.getUser("usuario");
                const matches = targetUser ? await listMatchesForUser(client, targetUser.id, 10) : await listRecentMatches(client, 10);
                if (matches.length === 0) return fail("Não há partidas para listar.");
                const lines = matches.map((match) => `\`${match.uuid}\`\n${formatMatchLine(match)}`).join("\n\n");
                const embed = new EmbedBuilder()
                    .setTitle(targetUser ? `Partidas de ${targetUser.username}` : "Últimas partidas")
                    .setColor(COLORS.brand)
                    .setDescription(lines.slice(0, 4096))
                    .setFooter(brandFooter(client, "Admin"));
                return interaction.editReply({ embeds: [embed] });
            }
        } catch (error) {
            console.error(`[admin] falha em ${subCommand}:`, error);
            return fail(MESSAGES.generic);
        }
    }
}
