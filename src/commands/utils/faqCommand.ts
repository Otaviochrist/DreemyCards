import { EmbedBuilder, CommandInteraction } from 'discord.js';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';

export default class extends Command {
    constructor() {super('faq','FAQ sobre DreemyCards',['SendMessages'])};
    buildCommand() {this.builder.setDMPermission(false)};

    async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
        const aboutEmbed = new EmbedBuilder()
        .setTitle(`❓ DreemyCards • Central de ajuda`)
        .setColor('#6C5CE7')
        .setDescription(`Encontre rapidamente os principais comandos do bot.\n\n` +
            `**O bot não responde**\nUse os comandos com barra, como \`/pack\` e \`/elenco\`.\n\n` +
            `**Vender uma carta**\nUse \`/shop vender\` e informe o jogador pelo nome ou ID.\n\n` +
            `**Ver minha coleção**\nUse \`/elenco pagina:1\` para consultar suas cartas.\n\n` +
            `**Encontrar o ID de uma carta**\nO ID aparece abaixo do nome de cada jogador no elenco.\n\n` +
            `**Receber sua carta personalizada**\nSolicite sua ficha no canal de cards do servidor oficial.\n\n` +
            `**Resetar uma posição**\nUse \`/position reset\` e escolha a posição.\n\n` +
            `**Jogar uma partida**\nUse \`/match\` e mencione o adversário. Os dois precisam de 11 jogadores no \`/time\`.`)
        .setFooter({text:"DreemyCards • Ajuda rápida"})
        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
        return interaction.reply({ embeds: [aboutEmbed], ephemeral: true});
    };
};