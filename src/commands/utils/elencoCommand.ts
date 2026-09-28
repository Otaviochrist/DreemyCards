import { EmbedBuilder, ChatInputCommandInteraction } from 'discord.js';
import { calculatePlayer, resolvePlayerPosition } from '../../controllers/playersManager';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';
import { resolvePlayersInElenco, sliceArray } from '../../controllers/elencoController';

export default class extends Command {
    constructor() {super('elenco','Ver o elenco de jogadores do seu time.',['SendMessages'])};
    buildCommand() {this.builder.setDMPermission(false).addIntegerOption((option) => option
        .setName('pagina')
        .setDescription('Selecione a página')
        .setRequired(true)
        .setMinValue(1).setMaxValue(100))};
    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const page = interaction.options.getInteger('pagina', true);
        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }});
        if(!findUser) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**`, ephemeral: true });
        const resolveElenco: any = await resolvePlayersInElenco(client, sliceArray(findUser.elenco, 8)[page as number - 1]);
        if(!resolveElenco || resolveElenco.length <= 0) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Você não possui jogadores nesta pagina (${page as number})**`, ephemeral: true});
        const totalPages = Math.max(1, Math.ceil(findUser.elenco.length / 8));
        const arrowEmoji = "⚽";
        const _embed = new EmbedBuilder()
        .setTitle(`📋 ${findUser.timeSigla} ${findUser.timeName} • Seu elenco`)
        .setDescription(`Página **${page}/${totalPages}**  •  **${findUser.elenco.length}** carta(s)\n` +
            `Use \`/shop vender\` para negociar uma carta.`)
        .setColor("#6C5CE7")
        .setFooter({ text: "DreemyCards • Coleção de jogadores" })
        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
        
        for (const jogador of resolveElenco) {
            const resolvePosition = resolvePlayerPosition(jogador);
            const calculateVendaValue = calculatePlayer(jogador, "compra").format;
            _embed.addFields({
                name: `${arrowEmoji}  ${jogador.nome}  •  ${jogador.raridade}`,
                value: `\`ID ${jogador.id}\`  •  📍 ${resolvePosition}  •  ⭐ **${jogador.overall}**\n💰 Valor de mercado: **${calculateVendaValue}**`,
                inline: false,
            })
        }

        return interaction.reply({ embeds: [_embed]});
    };
}