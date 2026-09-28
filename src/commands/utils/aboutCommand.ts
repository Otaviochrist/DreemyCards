import { EmbedBuilder, CommandInteraction } from 'discord.js';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';

// export default class extends Command {
//     constructor() {super('about','Veja informações sobre o bot.',['SendMessages'])};
//     buildCommand() {this.builder.setDMPermission(false)};

//     async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
//         const aboutEmbed = new EmbedBuilder().setTitle(`DreemyCards (Versão: ${require("../../../package.json").version})`).setColor('DarkPurple').setDescription(`DreemyCards é um projeto desenvolvido por [@flaxeeydeveloper](https://github.com/flaxeeydeveloper)\n\nObrigado por usar o **DreemyCards**, para podermos melhorar sua experiência precisamos que você deixe sua avaliação no privado de <@883461315769819208>.\n\nVocê pode ganhar recompensas ao reportar bugs/erros dependendo de sua gravidade.\n\n**Atenção: DreemyCards nunca irá pedir senha/informações pessoais, caso isso ocorra, você está sendo possível alvo de hackers.**`).setFooter({text:"Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)"}).setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
//         console.log(client.jogadores.jogadores_all)
//         return interaction.reply({ embeds: [aboutEmbed], ephemeral: true});
//     }
// }

// export default class extends Command {
//     constructor() {super('about','Veja informações sobre o bot.',['SendMessages'])};
//     buildCommand() {this.builder.setDMPermission(false)};

//     async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
//         const aboutEmbed = new EmbedBuilder().setTitle(`DreemyCards (Versão: ${require("../../../package.json").version})`).setColor('DarkPurple').setDescription(`DreemyCards é um projeto desenvolvido por [@flaxeeydeveloper](https://github.com/flaxeeydeveloper)\n\nObrigado por usar o **DreemyCards**, para podermos melhorar sua experiência precisamos que você deixe sua avaliação no privado de <@883461315769819208>.\n\nVocê pode ganhar recompensas ao reportar bugs/erros dependendo de sua gravidade.\n\n**Atenção: DreemyCards nunca irá pedir senha/informações pessoais, caso isso ocorra, você está sendo possível alvo de hackers.**`).setFooter({text:"Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)"}).setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
//         console.log(client.jogadores.jogadores_all)
//         return interaction.reply({ embeds: [aboutEmbed], ephemeral: true});
//     }
// }

export default class extends Command {
    constructor() {super('about','Veja informações sobre o bot.',['SendMessages'])};
    buildCommand() {this.builder.setDMPermission(false)};

    async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }});
        if(!findUser) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**`, ephemeral: true });
        const aboutEmbed = new EmbedBuilder()
            .setTitle("🎴 DreemyCards")
            .setColor("#6C5CE7")
            .setDescription("Monte seu elenco, abra packs e jogue partidas contra outros times.\n\n" +
                "Comece com `/registrar`, depois use `/pack` para abrir seu primeiro pacote.\n\n" +
                "📋 `/elenco`  •  consulte sua coleção\n" +
                "⚽ `/match`  •  jogue uma partida\n" +
                "📜 `/historico`  •  veja os últimos resultados\n" +
                "💰 `/money`  •  veja seu saldo\n" +
                "❓ `/faq`  •  encontre ajuda rápida")
            .setFooter({ text: "DreemyCards v5.0.0 • Boa sorte nas suas aberturas!" });
        return interaction.reply({ embeds: [aboutEmbed], ephemeral: true });
    }
}

// export default class extends Command {
//     constructor() {super('about','Veja informações sobre o bot.',['SendMessages'])};
//     buildCommand() {this.builder.setDMPermission(false)};

//     async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
//         setInterval(async() => {
//             await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }}).then(() => { 
//                 console.log("ok")
//             })
//         }, 500);
//     }
// }