import { EmbedBuilder, ChatInputCommandInteraction, ButtonBuilder, ActionRowBuilder, ButtonStyle, ButtonInteraction, User } from 'discord.js';
import { shop_findByNameInClient, calculatePlayer, resolvePlayerPosition } from '../../controllers/playersManager'
import DreemyClient from '../../client';
import { randomUUID as uuid } from 'crypto';
import Command from '../../controllers/commandStructure';
import { ButtonCollector } from '../../controllers/collectorController';
import { buyPlayer, sellPlayer } from '../../controllers/economyManager';

export default class extends Command {
    constructor() {super('shop','Faça ações com base na economia do bot, compre e venda jogadores.',['SendMessages'])};
    buildCommand() {
        this.builder.setDMPermission(false)
        .addStringOption(option => 
            option.setName("action")
            .setDescription("Escolha sua ação: (Mostrar/Comprar/Vender)")
            .setRequired(true)
            .addChoices(
                { name: "mostrar", value: "action_mostrar" },
                { name: "comprar", value: "action_comprar" },
                { name: "vender", value: "action_vender" },
            ))
            .addStringOption((option) => 
            option.setName("jogador")
            .setDescription("Insira o nome do jogador desejado.")
            .setRequired(true));
    };

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }});
        if(!findUser) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**`, ephemeral: true });
        const user_action = interaction.options.getString('action', true);
        const requestedPlayer = interaction.options.getString('jogador', true).toLowerCase();
        if(user_action === "action_mostrar") {
            const player = await shop_findByNameInClient(requestedPlayer, client);
            if(!player) return interaction.reply({ content: `<:Negado:1023390188782751836> | **O jogador requisitado não existe.**`, ephemeral: true });
            const resolvePlayerPrice_compra = calculatePlayer(player, "compra");
            const resolvePlayerPrice_venda = calculatePlayer(player, "venda");
            const resolvePlayerPrice_xdiff = calculatePlayer(player, "compra").value;
            let calculatePlayerDiff;


            if(findUser.money > resolvePlayerPrice_compra.value) {
                calculatePlayerDiff = (0).toLocaleString("pt-BR", {style: "currency",currency: "EUR"});
            } else {
                calculatePlayerDiff = (resolvePlayerPrice_xdiff - findUser.money).toLocaleString("pt-BR", {style: "currency",currency: "EUR",});
            }
            const positionResolved = resolvePlayerPosition(player);
            const _showEmbed = new EmbedBuilder()
            .setTitle(`(${player.id}) ${player.nome} [${player.overall}] `)
            .setColor("White")
            .setFooter({text:"Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)"})
            .setImage(player.foto_card)
            .setThumbnail('https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480');
            
            if(["flaxeey", "tudo estranho"].includes(player.nome.toLowerCase())) {
                _showEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n\n***Você não pode comprar este jogador. Você pode apenas obter em packs ou no comando obter.***`)
               return interaction.reply({ embeds: [_showEmbed] });
            };          
            _showEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Compra): ${resolvePlayerPrice_compra.format}***\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n***Você precisa de ${calculatePlayerDiff} para comprar este jogador.***`)
            interaction.reply({ embeds: [_showEmbed]})
        };

        if(user_action === "action_comprar") {
            const player = await shop_findByNameInClient(requestedPlayer, client);
            if(!player) return interaction.reply({ content: `<:Negado:1023390188782751836> | **O jogador requisitado não existe.**`, ephemeral: true });
            const resolvePlayerPrice_compra = calculatePlayer(player, "compra");
            const resolvePlayerPrice_venda = calculatePlayer(player, "venda");
            const resolvePlayerPrice_xdiff = calculatePlayer(player, "compra").value;
            const positionResolved = resolvePlayerPosition(player);
            let calculatePlayerDiff;
            if(findUser.money > resolvePlayerPrice_compra.value) {
                calculatePlayerDiff = (0).toLocaleString("pt-BR", {style: "currency",currency: "EUR"});
            } else {
                calculatePlayerDiff = (resolvePlayerPrice_xdiff - findUser.money).toLocaleString("pt-BR", {style: "currency",currency: "EUR",});
            }

            const _compraEmbed = new EmbedBuilder()
            .setTitle(`(${player.id}) ${player.nome} [${player.overall}] `)
            .setColor("White")
            .setFooter({text:"Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)"})
            .setImage(player.foto_card)
            .setThumbnail('https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480');
            const generateButtonID_1 = uuid();
            const generateButtonID_1Button = new ButtonBuilder().setCustomId(generateButtonID_1).setLabel("Comprar Jogador").setStyle(ButtonStyle.Danger)
            const row = new ActionRowBuilder<ButtonBuilder>().addComponents(generateButtonID_1Button);
            if(findUser.money < resolvePlayerPrice_compra.value) {
                _compraEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Compra): ${resolvePlayerPrice_compra.format}***\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n\n***Você precisa de ${calculatePlayerDiff} para comprar este jogador.***`)
               return interaction.reply({ embeds: [_compraEmbed] });
            };

            if(["flaxeey", "tudo estranho"].includes(player.nome.toLowerCase())) {
                _compraEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n\n***Você não pode comprar este jogador. Você pode apenas obter em packs ou no comando obter.***`)
               return interaction.reply({ embeds: [_compraEmbed] });
            };
            _compraEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Compra): ${resolvePlayerPrice_compra.format}***\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n***Você precisa de ${calculatePlayerDiff} para comprar este jogador.***\n\n***Você está prestes a comprar este jogador, deseja confirmar essa ação? (Esta ação é irreversível)***`)
            const _compraMessage = await interaction.reply({ embeds: [_compraEmbed], components: [row] });
            const buttonFilter = (buttonInteraction: ButtonInteraction) => buttonInteraction.customId === generateButtonID_1;
            const buttonCollector = new ButtonCollector(interaction as unknown as ButtonInteraction, buttonFilter, client);
            buttonCollector.createCollector(interaction.user.id, async(user: User, buttonInteraction: ButtonInteraction) => { 
                if(buttonInteraction.customId === generateButtonID_1) {
                    const result = await buyPlayer(client, interaction.user.id, player.id, resolvePlayerPrice_compra.value);
                    if (result.ok === false) {
                        const message = result.reason === "already_owned"
                            ? `<:Negado:1023390188782751836> | **<@${interaction.user.id}> Você já possui este jogador no elenco.**`
                            : `<:Negado:1023390188782751836> | **<@${interaction.user.id}> Não foi possível realizar a compra: saldo insuficiente ou usuário inexistente.**`;
                        return _compraMessage.edit({ content: message, embeds: [], components: []});
                    }
                    await Promise.resolve().then(() => {
                        _compraEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Compra): ${resolvePlayerPrice_compra.format}***\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n***Você precisa de ${calculatePlayerDiff} para comprar este jogador.***\n\n***__O jogador foi comprado com sucesso.__***`)
                        _compraMessage.edit({ embeds: [_compraEmbed], components: []});
                    }).catch(() => { 
                        return _compraMessage.edit({ content: `<:Negado:1023390188782751836> | **<@${interaction.user.id}> Não foi possível realizar a compra neste momento, tente novamente mais tarde.**`, embeds: [], components: []});
                    });
                }
            });
        };

        if(user_action === "action_vender") {
            const player = await shop_findByNameInClient(requestedPlayer, client);
            if(!player) return interaction.reply({ content: `<:Negado:1023390188782751836> | **O jogador requisitado não existe.**`, ephemeral: true });
            const resolvePlayerPrice_compra = calculatePlayer(player, "compra");
            const resolvePlayerPrice_venda = calculatePlayer(player, "venda");
            const resolvePlayerPrice_xdiff = calculatePlayer(player, "compra").value;
            const positionResolved = resolvePlayerPosition(player);
            let calculatePlayerDiff;
            if(findUser.money > resolvePlayerPrice_compra.value) {
                calculatePlayerDiff = (0).toLocaleString("pt-BR", {style: "currency",currency: "EUR"});
            } else {
                calculatePlayerDiff = (resolvePlayerPrice_xdiff - findUser.money).toLocaleString("pt-BR", {style: "currency",currency: "EUR",});
            };

            const _vendaEmbed = new EmbedBuilder()
            .setTitle(`(${player.id}) ${player.nome} [${player.overall}] `)
            .setColor("White")
            .setFooter({text:"Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)"})
            .setImage(player.foto_card)
            .setThumbnail('https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480');
            const generateButtonID_1 = uuid();
            const generateButtonID_1Button = new ButtonBuilder().setCustomId(generateButtonID_1).setLabel("Vender Jogador").setStyle(ButtonStyle.Danger)
            const row = new ActionRowBuilder<ButtonBuilder>().addComponents(generateButtonID_1Button);

            if(findUser.elenco.includes(player.id)) {
                if(["flaxeey", "tudo estranho"].includes(player.nome.toLowerCase())) {
                    _vendaEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n\n***Você não pode comprar este jogador. Você pode apenas obter em packs ou no comando obter.***`)
                } else {
                _vendaEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Compra): ${resolvePlayerPrice_compra.format}***\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n***Você precisa de ${calculatePlayerDiff} para comprar este jogador.***\n\n***Você está prestes a vender este jogador, deseja confirmar essa ação? (Esta ação é irreversível)***`);
                };
                var _vendaMessage = await interaction.reply({ embeds: [_vendaEmbed], components: [row]});
                const buttonFilter = (buttonInteraction: ButtonInteraction) => buttonInteraction.customId === generateButtonID_1;
                const buttonCollector = new ButtonCollector(interaction as unknown as ButtonInteraction, buttonFilter, client);
                buttonCollector.createCollector(interaction.user.id, async(user: User, buttonInteraction: ButtonInteraction) => { 
                    const result = await sellPlayer(client, interaction.user.id, player.id, resolvePlayerPrice_venda.value);
                    if (!result.ok) {
                        return _vendaMessage.edit({
                            content: `<:Negado:1023390188782751836> | **<@${interaction.user.id}> Este jogador já não está no seu elenco.**`,
                            embeds: [],
                            components: [],
                        });
                    }
                    await Promise.resolve().then(() => { 
                        _vendaEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***O jogador foi vendido com sucesso.***`);
                        return _vendaMessage.edit({ embeds: [_vendaEmbed], components: []});
                    }).catch(() => {
                        return _vendaMessage.edit({ content: `<:Negado:1023390188782751836> | **<@${interaction.user.id}> Não foi possível realizar a compra neste momento, tente novamente mais tarde.**`, embeds: [], components: []});
                    });
                });

            } else {
                if(["flaxeey", "tudo estranho"].includes(player.nome.toLowerCase())) {
                    _vendaEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n\n***Você não pode comprar este jogador. Você pode apenas obter em packs ou no comando obter.***`)
                    return interaction.reply({ embeds: [_vendaEmbed], components: []});
                } else {
                _vendaEmbed.setDescription(`***Nome: ${player.nome}***\n***Overall: ${player.overall}***\n***Habilidade: ${player.habilidade}***\n***Nacionalidade: ${player.pais}***\n***Posição: ${positionResolved}***\n\n***Preço (Compra): ${resolvePlayerPrice_compra.format}***\n***Preço (Venda): ${resolvePlayerPrice_venda.format}***\n***Você precisa de ${calculatePlayerDiff} para comprar este jogador.***\n\n***Você não possui este jogador no elenco.***`);
                return interaction.reply({ embeds: [_vendaEmbed], components: [] });
                };
            };
        };
    }
}