import { EmbedBuilder, CommandInteraction, ButtonBuilder, ButtonStyle, ActionRowBuilder, ButtonInteraction, User } from 'discord.js';
import { generatePlayers, resolvePlayerPosition, calculatePlayer } from '../../controllers/playersManager';
import { ButtonCollector } from '../../controllers/collectorController';
import { randomUUID as uuid } from 'node:crypto';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';
import { addPackPlayer, claimCooldown } from '../../controllers/economyManager';

export default class extends Command {
    constructor() {super('obter','Obtenha uma card aleatória (30 minutos de timeout).',['SendMessages'])};
    buildCommand() {this.builder.setDMPermission(false)};
    getTimeRemaining(lastCommandUsage: number, cooldownTime: number): number {const now = Date.now();const elapsedTime = now - lastCommandUsage;const remainingTime = cooldownTime - elapsedTime;return remainingTime;}
    async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }});
        if(!findUser) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**`, ephemeral: true });
        const cooldownTime = 30 * 60 * 1000; const lastCommandUsage = Number(findUser.obterCooldown);
        const raridades_chances: Array<number> = [55, 27, 14, 2, 1];
        const generatedPlayers = await generatePlayers(raridades_chances, client, 1);
        const _generatedPlayer = generatedPlayers[0];
        if (!_generatedPlayer) {
            return interaction.reply({ content: `<:Negado:1023390188782751836> | **Um erro inesperado aconteceu, tente novamente mais tarde.**`, ephemeral: true });
        }
        const cooldownClaimed = await claimCooldown(client, interaction.user.id, "obterCooldown", cooldownTime);
        if (!cooldownClaimed) {
            const remainingTime = this.getTimeRemaining(lastCommandUsage, cooldownTime);
            const minutes = Math.floor(remainingTime / 60000);
            const seconds = Math.floor((remainingTime % 60000) / 1000);
            const resolvedT = minutes <= 0 ? `${seconds} segundos` : `${minutes} minutos e ${seconds} segundos`;
            return interaction.reply({ content: `<:Negado:1023390188782751836> | **Você não pode usar este comando no momento, você está em cooldown**: \`${resolvedT}\`.`, ephemeral: true });
        }
            const _obterEmbed = new EmbedBuilder()
            .setTitle(`🎁 Carta diária disponível`)
            .setColor("#6C5CE7")
            .setDescription(`Você recebeu uma carta e precisa escolher o destino dela.\n\n` +
                `**${_generatedPlayer.nome}**  •  ${_generatedPlayer.raridade}\n` +
                `📍 ${resolvePlayerPosition(_generatedPlayer)}  •  ⭐ Overall **${_generatedPlayer.overall}**\n` +
                `✨ ${_generatedPlayer.habilidade}  •  🌍 ${_generatedPlayer.pais}\n\n` +
                `Escolha **Salvar** para adicionar ao elenco ou **Vender** para receber o valor da carta.`)
            .setImage(_generatedPlayer.foto_card);
            const generateButtonID_1 = uuid(); const generateButtonID_2 = uuid();
            const generateButtonID_1Button = new ButtonBuilder().setCustomId(generateButtonID_1).setLabel("Salvar no elenco").setEmoji("📥").setStyle(ButtonStyle.Primary);
            const generateButtonID_2Button = new ButtonBuilder().setCustomId(generateButtonID_2).setLabel("Vender carta").setEmoji("💰").setStyle(ButtonStyle.Danger)
            const row = new ActionRowBuilder<ButtonBuilder>().addComponents(generateButtonID_1Button, generateButtonID_2Button);
            const obterm = await interaction.reply({ embeds: [_obterEmbed], components: [row]})
            const buttonFilter = (buttonInteraction: ButtonInteraction) => buttonInteraction.customId === generateButtonID_1 || buttonInteraction.customId === generateButtonID_2;
            const buttonCollector = new ButtonCollector(interaction as unknown as ButtonInteraction, buttonFilter, client)
            var venda = calculatePlayer(_generatedPlayer, "venda");
            let decisionProcessed = false;
            buttonCollector.createCollector(interaction.user.id, async(user: User, buttonInteraction: ButtonInteraction) => { 
                if (decisionProcessed) return;
                decisionProcessed = true;
                if(buttonInteraction.customId === generateButtonID_1) { 
                    const receivedPlayerId = _generatedPlayer.id
                    const playerElenco = findUser.elenco;
                    if(playerElenco.includes(receivedPlayerId)) {
                        const _repeatPlayerEmbed = new EmbedBuilder() 
                        .setTitle(`♻️ Carta repetida`)
                        .setColor("#F39C12")
                        .setDescription(`Você já possui **${_generatedPlayer.nome}** no elenco.\n\n` +
                            `A carta foi vendida automaticamente por **${venda.format}**.`)
                        .setImage(_generatedPlayer.foto_card)
                        await addPackPlayer(client, interaction.user.id, receivedPlayerId, venda.value);
                        await obterm.edit({ components: [], embeds: [_repeatPlayerEmbed] });
                    } else {
                        const _savedPlayerEmbed = new EmbedBuilder() 
                        .setTitle(`📥 Carta salva no elenco`)
                        .setColor("#2ECC71")
                        .setDescription(`**${_generatedPlayer.nome}** foi adicionado à sua coleção.\n\n` +
                            `📍 ${resolvePlayerPosition(_generatedPlayer)}  •  ⭐ Overall **${_generatedPlayer.overall}**`)
                        .setImage(_generatedPlayer.foto_card)
                        await addPackPlayer(client, interaction.user.id, receivedPlayerId, 0);
                        await obterm.edit({ components: [], embeds: [_savedPlayerEmbed] });
                    }
                }
                if(buttonInteraction.customId === generateButtonID_2) {
                    const _vendaEmbed = new EmbedBuilder() 
                    .setTitle(`💰 Carta vendida`)
                    .setColor("#2ECC71")
                    .setDescription(`Você recebeu **${venda.format}** pela carta de **${_generatedPlayer.nome}**.`)
                    .setImage(_generatedPlayer.foto_card)
                    await client.prisma.dreemycards_users.update({ where: { id: interaction.user.id }, data: { money: { increment: venda.value } }});
                    await obterm.edit({ components: [], embeds: [_vendaEmbed ]});
                }
            });
        
    };
}