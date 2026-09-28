import { ChatInputCommandInteraction, PermissionFlagsBits, EmbedBuilder } from 'discord.js';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';
import { isConfiguredAdminGuild } from "../../security/authorization";
import { formatMatchLine, listMatchesForUser, listRecentMatches } from "../../controllers/matchHistory";



export default class extends Command {
    constructor() {super('admin','Execute funções de administrador do DreemyCards',[PermissionFlagsBits.Administrator])};
    buildCommand() {
        this.builder
            .setDMPermission(false)
            .addSubcommand(sub =>
                sub
                    .setName("blacklist")
                    .setDescription("Adicionar ou remover usuários da blacklist do DreemyCards")
                    .addStringOption(op =>
                        op
                            .setName("blacklist_id")
                            .setDescription("Insira a ID do usuário")
                            .setRequired(true)
                    )
                    .addBooleanOption(op =>
                        op
                            .setName("blacklist_boolean")
                            .setDescription("Adicionar ou remover da blacklist")
                            .setRequired(true)
                    )
            )
            .addSubcommand(sub =>
                sub
                    .setName("money")
                    .setDescription("Adicionar ou remover dinheiro de usuários do DreemyCards")
                    .addStringOption(op =>
                        op
                            .setName("money_id")
                            .setDescription("Insira a ID do usuário")
                            .setRequired(true)
                    )
                    .addStringOption(option =>
                        option
                            .setName('money_choice')
                            .setDescription('Escolha entre adicionar ou remover')
                            .setRequired(true)
                            .addChoices(
                                { name: 'Adicionar Dinheiro', value: 'add-money' },
                                { name: 'Remover Dinheiro', value: 'remove-money' }
                            )
                    )
                    .addIntegerOption((option) => option
                    .setName('money_amount')
                    .setDescription('Quantidade')
                    .setRequired(true)
                    .setMinValue(1).setMaxValue(99900000000))
            )
            .addSubcommand(sub =>
                sub
                    .setName("player")
                    .setDescription("Adicionar ou remover usuários da blacklist do DreemyCards")
                    .addStringOption(op =>
                        op
                            .setName("player_id")
                            .setDescription("Insira a ID do usuário")
                            .setRequired(true)
                    )
                    .addStringOption(option =>
                        option
                            .setName('player_choice')
                            .setDescription('Escolha entre adicionar ou remover')
                            .setRequired(true)
                            .addChoices(
                                { name: 'Adicionar Jogador', value: 'add-player' },
                                { name: 'Remover Jogador', value: 'remove-player' }
                            )
                    )
                    .addStringOption(option =>
                        option
                            .setName('player_rid')
                            .setDescription('ID da carta')
                            .setRequired(true)
                    )
            )
            .addSubcommand(sub =>
                sub
                    .setName("partida_remover")
                    .setDescription("Remover uma partida do histórico")
                    .addStringOption(op =>
                        op
                            .setName("partida_id")
                            .setDescription("ID da partida (uuid)")
                            .setRequired(true)
                    )
            )
            .addSubcommand(sub =>
                sub
                    .setName("partida_resetar")
                    .setDescription("Apagar o histórico de partidas")
                    .addBooleanOption(op =>
                        op
                            .setName("confirmar")
                            .setDescription("Confirme que deseja apagar o histórico")
                            .setRequired(true)
                    )
                    .addUserOption(op =>
                        op
                            .setName("usuario")
                            .setDescription("Se informado, apaga só as partidas deste usuário")
                            .setRequired(false)
                    )
            )
            .addSubcommand(sub =>
                sub
                    .setName("partida_listar")
                    .setDescription("Listar as últimas partidas gravadas")
                    .addUserOption(op =>
                        op
                            .setName("usuario")
                            .setDescription("Se informado, lista só as partidas deste usuário")
                            .setRequired(false)
                    )
            )
    }
    

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ ephemeral: true });
        if (!isConfiguredAdminGuild(interaction.guildId) ||
            !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            return interaction.editReply({
                content: "<:Negado:1023390188782751836> | **Você não tem permissão para usar este comando neste servidor.**",
            });
        }
        const subCommand = interaction.options.getSubcommand();
        
        if(subCommand === 'blacklist') {
            const targetID = interaction.options.getString("blacklist_id", true);
            const targetAction = interaction.options.getBoolean("blacklist_boolean", true);
            const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: targetID }});
            if(!findUser) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, o usuário não possui um time criado.**` });
            await client.prisma.dreemycards_users.update({ where: { id: targetID }, data: { blacklist: targetAction }}).then(() => { 
                return interaction.editReply({ content: `<:Aprovado:1023389837199421500> | **A ação requisitada foi concluida com sucesso.** (Esta ação pode demorar 5 minutos até que tenha efeito total)` })
            }).catch((err) => { 
                return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível completar esta ação no momento, tente novamente mais tarde.**` })
            });
        };

        if(subCommand === 'money') {
            const targetID = interaction.options.getString("money_id", true);
            const targetAction = interaction.options.getString("money_choice", true);
            const targetValue = interaction.options.getInteger("money_amount", true);
            const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: targetID }});
            if(!findUser) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, o usuário não possui um time criado.**` });
            if(targetAction === "add-money") {
                await client.prisma.dreemycards_users.update({ where: { id: targetID }, data: { money: { increment: targetValue } }}).then(() => { 
                    return interaction.editReply({ content: `<:Aprovado:1023389837199421500> | **A ação requisitada foi concluida com sucesso.**` })
                }).catch((err) => { 
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível completar esta ação no momento, tente novamente mais tarde.**` })
                });
            };
            if(targetAction === "remove-money") {
                await client.prisma.dreemycards_users.updateMany({ where: { id: targetID, money: { gte: targetValue } }, data: { money: { decrement: targetValue } }}).then((result) => { 
                    if (result.count === 0) return interaction.editReply({ content: "<:Negado:1023390188782751836> | **Saldo insuficiente para remover esse valor.**" });
                    return interaction.editReply({ content: `<:Aprovado:1023389837199421500> | **A ação requisitada foi concluida com sucesso.**` })
                }).catch((err) => { 
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível completar esta ação no momento, tente novamente mais tarde.**` })
                });
            };
        };

        if(subCommand === 'player') {
            const targetID = interaction.options.getString("player_id", true);
            const targetAction = interaction.options.getString("player_choice", true);
            const targetValue = interaction.options.getString("player_rid", true);
            const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: targetID }});
            if(!findUser) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, o usuário não possui um time criado.**` });
            const requestPlayersInDatabase: any = await client.prisma.dreemycards_players.findUnique({ where: { fdc: "1" }});
            if(targetAction === 'add-player') {
                if(findUser.elenco.includes(targetValue)) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Este usuário já possui este jogador no elenco.**` });
                if(!requestPlayersInDatabase.all_ids.includes(targetValue)) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Esta ID não existe no banco de dados.**` });
                findUser.elenco.push(targetValue);
                await client.prisma.dreemycards_users.update({ where: { id: targetID }, data: { elenco: findUser.elenco}}).then(() => { 
                    return interaction.editReply({ content: `<:Aprovado:1023389837199421500> | **A ação requisitada foi concluida com sucesso.**` })
                }).catch((err) => { 
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível completar esta ação no momento, tente novamente mais tarde.**` })
                });
            };
            if(targetAction === 'remove-player') {
                if(!findUser.elenco.includes(targetValue)) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Este usuário não possui este jogador no elenco.**` });
                if(!requestPlayersInDatabase.all_ids.includes(targetValue)) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Esta ID não existe no banco de dados.**` });
                const index = findUser.elenco.findIndex(jogador => jogador === targetValue);
                if (index !== -1) {
                    findUser.elenco.splice(index, 1);
                    findUser.jogadores = {"gol": "000000","zag": ["000000", "000000", "000000", "000000"],"mc": ["000000", "000000", "000000"],"p": ["000000", "000000"],"ca": "000000"};
                };

                await client.prisma.dreemycards_users.update({ where: { id: targetID }, data: { elenco: findUser.elenco }}).then(() => { 
                    return interaction.editReply({ content: `<:Aprovado:1023389837199421500> | **A ação requisitada foi concluida com sucesso.**` })
                }).catch((err) => { 
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível completar esta ação no momento, tente novamente mais tarde.**` })
                });
            };
        };

        if(subCommand === 'partida_remover') {
            const matchId = interaction.options.getString("partida_id", true).trim();
            try {
                const deleted = await client.prisma.dreemycards_matches.deleteMany({ where: { uuid: matchId } });
                if (deleted.count === 0) {
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não existe partida com esse ID.**` });
                }
                return interaction.editReply({ content: `<:Aprovado:1023389837199421500> | **Partida \`${matchId}\` removida do histórico.**` });
            } catch (err) {
                console.error("[admin] falha ao remover partida:", err);
                return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível completar esta ação no momento, tente novamente mais tarde.**` });
            }
        };

        if(subCommand === 'partida_resetar') {
            const confirmed = interaction.options.getBoolean("confirmar", true);
            const targetUser = interaction.options.getUser("usuario");
            if (!confirmed) {
                return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Marque confirmar como verdadeiro para apagar o histórico.**` });
            }
            try {
                const deleted = targetUser
                    ? await client.prisma.dreemycards_matches.deleteMany({
                        where: {
                            OR: [
                                { challengerId: targetUser.id },
                                { opponentId: targetUser.id },
                            ],
                        },
                    })
                    : await client.prisma.dreemycards_matches.deleteMany({});
                if (targetUser) {
                    return interaction.editReply({ content: `<:Aprovado:1023389837199421500> | **Histórico de <@${targetUser.id}> apagado.** (${deleted.count} partida(s))` });
                }
                return interaction.editReply({ content: `<:Aprovado:1023389837199421500> | **Histórico de partidas apagado.** (${deleted.count} partida(s))` });
            } catch (err) {
                console.error("[admin] falha ao resetar histórico de partidas:", err);
                return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível completar esta ação no momento, tente novamente mais tarde.**` });
            }
        };

        if(subCommand === 'partida_listar') {
            const targetUser = interaction.options.getUser("usuario");
            try {
                const matches = targetUser
                    ? await listMatchesForUser(client, targetUser.id, 10)
                    : await listRecentMatches(client, 10);
                if (matches.length === 0) {
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não há partidas para listar.**` });
                }
                const lines = matches.map((match) => `\`${match.uuid}\`\n${formatMatchLine(match)}`).join("\n\n");
                const embed = new EmbedBuilder()
                    .setTitle(targetUser ? `Partidas de ${targetUser.username}` : "Últimas partidas")
                    .setColor(0x6c5ce7)
                    .setDescription(lines.slice(0, 4096))
                    .setFooter({ text: "DreemyCards" });
                return interaction.editReply({ embeds: [embed] });
            } catch (err) {
                console.error("[admin] falha ao listar partidas:", err);
                return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível completar esta ação no momento, tente novamente mais tarde.**` });
            }
        };
        
        // console.log(interaction.options.getSubcommand());
        // console.log(interaction.options.get("blacklist_id"));
        // console.log(interaction.options.get("blacklist_boolean"))
    };
};