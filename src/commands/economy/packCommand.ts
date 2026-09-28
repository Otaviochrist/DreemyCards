import { EmbedBuilder, CommandInteraction, StringSelectMenuBuilder, ActionRowBuilder, StringSelectMenuOptionBuilder, User, SelectMenuInteraction, AttachmentBuilder } from 'discord.js';
import path from 'node:path';
import { calculateRaridades, definePrice, generatePlayers, calculatePlayer, resolvePlayerPosition } from '../../controllers/playersManager';
import { SelectMenuCollector } from '../../controllers/collectorController';
import Command from '../../controllers/commandStructure';
import DreemyClient from '../../client';
import { randomUUID } from 'crypto';
import { addPackPlayer, chargePackAndAwardPlayers, claimCooldown } from '../../controllers/economyManager';

const PACK_COLORS = {
    bronze: "#CD7F32",
    raro: "#C0C0C0",
    epico: "#FFD700",
    lendario: "#9B59B6",
} as const;
const PACK_FOOTER = "DreemyCards v5.0.0 • Packs e recompensas";
const PACK_THUMBNAIL = "https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480";

const formatMoney = (value: number) =>
    value.toLocaleString("pt-BR", { style: "currency", currency: "EUR" });

export default class extends Command {
    constructor() {super('pack','Pegue seus packs diarios ou compre-os.',['SendMessages'])};
    buildCommand() {this.builder.setDMPermission(false)};
    getTimeRemaining(lastCommandUsage: number, cooldownTime: number): number {const now = Date.now();const elapsedTime = now - lastCommandUsage;const remainingTime = cooldownTime - elapsedTime;return remainingTime;}
    async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
        await interaction.deferReply();
        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }});
        if(!findUser) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**` });
        const _initialEmbed = new EmbedBuilder()
        .setTitle(`📦 DreemyCards • Central de Packs`)
        .setColor(PACK_COLORS.bronze)
        .setFooter({ text: PACK_FOOTER })
        .setDescription(`Escolha uma opção abaixo para abrir um pack.\n\n` +
            `**Packs pagos**\n` +
            `🟤 Bronze  •  ${formatMoney(15_000_000)}\n` +
            `⚪ Raro  •  ${formatMoney(30_000_000)}\n` +
            `🟡 Épico  •  ${formatMoney(50_000_000)}\n` +
            `🟣 Lendário  •  ${formatMoney(75_000_000)}\n\n` +
            `**Packs diários**\n` +
            `☀️ Comum  •  disponível a cada 24 horas\n` +
            `⭐ Assinante / Booster  •  conforme sua vantagem\n\n` +
            `> Cartas repetidas são vendidas automaticamente durante a abertura.`)
        .setThumbnail(PACK_THUMBNAIL);
        
        const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder()
            .setCustomId(randomUUID())
            .setPlaceholder('Escolha o pack que deseja abrir')
            .addOptions(
                new StringSelectMenuOptionBuilder()
                .setLabel('🟤 Bronze')
                .setDescription('3 cartas • € 15.000.000,00')
                .setValue('pack_bronze')
                .setEmoji('💶'),
            new StringSelectMenuOptionBuilder()
                .setLabel('⚪ Raro')
                .setDescription('3 cartas • € 30.000.000,00')
                .setValue('pack_raro')
                .setEmoji('💶'),
            new StringSelectMenuOptionBuilder()
                .setLabel('🟡 Épico')
                .setDescription('4 cartas • € 50.000.000,00')
                .setValue('pack_epico')
                .setEmoji('💶'),
            new StringSelectMenuOptionBuilder()
                .setLabel('🟣 Lendário')
                .setDescription('5 cartas • € 75.000.000,00')
                .setValue('pack_lendario')
                .setEmoji('💶'),
                new StringSelectMenuOptionBuilder()
                .setLabel('☀️ Pack Diário')
                .setDescription('3 cartas • resgate gratuito diário')
                .setValue('pack_daily_common')
                .setEmoji('☀'),
                new StringSelectMenuOptionBuilder()
                .setLabel('⭐ Pack Assinante')
                .setDescription('3 cartas • vantagem de assinante')
                .setValue('pack_daily_assinante')
                .setEmoji('☀'),
                new StringSelectMenuOptionBuilder()
                .setLabel('🚀 Pack Booster')
                .setDescription('3 cartas • vantagem de booster')
                .setValue('pack_daily_booster')
                .setEmoji('☀'),
            )
        );
        const _initialPackMessage = await interaction.editReply({ embeds: [_initialEmbed ], components: [row]});
        const selectMenuCollector = new SelectMenuCollector(_initialPackMessage, client);
        selectMenuCollector.createCollector(interaction.user.id, async (user: User, selectMenuInteraction: SelectMenuInteraction) => { 
            if(selectMenuInteraction.values[0] === 'pack_bronze') {
                await interaction.editReply({ content: `⏳ **Preparando seu pack Bronze...**\nVerificando saldo e gerando suas cartas.`, components: [], embeds: []});
                const price = await definePrice("bronze"); const diff = price - findUser.money;
                if(findUser.money < price) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não possui dinheiro suficiente para comprar este pacote, você precisa de mais ${diff.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR'})}.**`, components: [], embeds: []})
                const raridades_chances = await calculateRaridades("bronze");
                const players = await generatePlayers(raridades_chances, client, 3);
                if (!await chargePackAndAwardPlayers(client, interaction.user.id, price, players.map((player) => ({ id: player.id, resaleValue: calculatePlayer(player, "venda").value })))) {
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não possui dinheiro suficiente para comprar este pacote.**`, components: [], embeds: []});
                }
                let playersReceived = 0; let updateTime = 5000; let totalMoneyReceived = 0;
                const bronzePackAttachment = new AttachmentBuilder(path.join(process.cwd(), "assets", "bronze-pack.png"), { name: "bronze-pack.png" });
                const _startingRevealEmbed = new EmbedBuilder()
                .setTitle(`DreemyCards | Pacote Bronze`)
                .setColor(PACK_COLORS.bronze)
                .setDescription(`⏳ **A revelação começa em alguns segundos...**\n\n` +
                    `As cartas serão mostradas uma por uma.\n` +
                    `♻️ Cartas repetidas são vendidas automaticamente.`)
                .setImage("attachment://bronze-pack.png")
                .setFooter({ text: PACK_FOOTER })
                .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                await interaction.editReply({ content: `<@${interaction.user.id}>`, components: [], embeds: [_startingRevealEmbed], files: [bronzePackAttachment]});
                
                for (const [index, player] of players.entries()) {
                    playersReceived++; 
                    await new Promise(resolve => setTimeout(resolve, updateTime));
                    if(findUser.elenco.includes(player.id)) {
                        const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                        const autoVendaResolve = await calculatePlayer(player, "venda"); const resolvedPriceVenda = autoVendaResolve.format;
                        const _repeatPlayerEmbed = new EmbedBuilder()
                        .setTitle(`DreemyCards | Pacote Bronze`)
                        .setColor(PACK_COLORS.bronze)
                        .setDescription(`♻️ **Carta repetida automaticamente vendida**\n\n` +
                            `**${player.nome}** • ${player.raridade}\n` +
                            `📍 ${resolvePlayerPosition(player)}  •  ⭐ Overall ${player.overall}\n` +
                            `✨ ${player.habilidade}  •  💰 Venda: **${resolvedPriceVenda}**`)
                        .setFooter({ text: `Card [${playersReceived}/3]` })
                        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                        interaction.editReply({ embeds: [_repeatPlayerEmbed], components: [], attachments: []});
                    } else {
                        const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                        const _displayPlayerEmbed = new EmbedBuilder()
                        .setTitle(`DreemyCards | Pacote Bronze`)
                        .setColor(PACK_COLORS.bronze)
                        .setDescription(`__***Você recebeu o jogador ${player.nome}***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                        .setFooter({ text: `Card [${playersReceived}/3]`})
                        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                        interaction.editReply({ embeds: [_displayPlayerEmbed], components: [], attachments: []});
                    };

                    if (index === players.length - 1) {
                        setTimeout(async() => {
                            const bestPlayer = players.reduce((prev, current) => (prev.overall > current.overall) ? prev : current);
                            const receivedPlayersEmbed = new EmbedBuilder()
                            .setTitle(`🟤 DreemyCards • Pack Bronze concluído`)
                            .setColor(PACK_COLORS.bronze)
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                            .setFooter({ text: PACK_FOOTER });
                            for (const receivedPlayer of players) {
                                const toResolvePrice = calculatePlayer(receivedPlayer, "compra"); const resolved = toResolvePrice.format;
                                totalMoneyReceived += toResolvePrice.value;
                                receivedPlayersEmbed.addFields({
                                    name: `${receivedPlayer.nome} (${receivedPlayer.overall} - ${receivedPlayer.raridade})`,
                                    value: `**${resolved}**`
                                });
                                receivedPlayersEmbed.setDescription(`\`Valor total:\` ${totalMoneyReceived.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR' })}`);
                            };
                            
                            interaction.editReply({ embeds: [receivedPlayersEmbed], attachments: [] });
                        }, updateTime);
                    };
                };
            };

            if(selectMenuInteraction.values[0] === 'pack_raro') {
                interaction.editReply({ content: `\`Processando Requisição...\``, components: [], embeds: []});
                const price = await definePrice("raro"); const diff = price - findUser.money;
                if(findUser.money < price) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não possui dinheiro suficiente para comprar este pacote, você precisa de mais ${diff.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR'})}.**`, components: [], embeds: []})
                const raridades_chances = await calculateRaridades("raro");
                const players = await generatePlayers(raridades_chances, client, 3);
                if (!await chargePackAndAwardPlayers(client, interaction.user.id, price, players.map((player) => ({ id: player.id, resaleValue: calculatePlayer(player, "venda").value })))) {
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não possui dinheiro suficiente para comprar este pacote.**`, components: [], embeds: []});
                }
                let playersReceived = 0; let updateTime = 5000; let totalMoneyReceived = 0;
                const _startingRevealEmbed = new EmbedBuilder()
                .setTitle(`DreemyCards | Pacote Raro`)
                .setColor(PACK_COLORS.raro)
                .setDescription(`⏳ **A revelação começa em alguns segundos...**\n\n` +
                    `As cartas serão mostradas uma por uma.\n` +
                    `♻️ Cartas repetidas são vendidas automaticamente.`)
                .setFooter({ text: PACK_FOOTER })
                .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                await interaction.editReply({ content: `<@${interaction.user.id}>`, components: [], embeds: [_startingRevealEmbed]});
                
                for (const [index, player] of players.entries()) {
                    playersReceived++; 
                    await new Promise(resolve => setTimeout(resolve, updateTime));
                    if(findUser.elenco.includes(player.id)) {
                        const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                        const autoVendaResolve = await calculatePlayer(player, "venda"); const resolvedPriceVenda = autoVendaResolve.format;
                        const _repeatPlayerEmbed = new EmbedBuilder()
                        .setTitle(`DreemyCards | Pacote Raro`)
                        .setColor(PACK_COLORS.raro)
                        .setDescription(`__***Você já possui este jogador no elenco (${player.nome})***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                        .setFooter({ text: `Card [${playersReceived}/3]` })
                        .setImage(player.foto_card)
                        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                        interaction.editReply({ embeds: [_repeatPlayerEmbed], components: [], files: []});
                    } else {
                        const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                        const _displayPlayerEmbed = new EmbedBuilder()
                        .setTitle(`DreemyCards | Pacote Raro`)
                        .setColor(PACK_COLORS.raro)
                        .setDescription(`__***Você recebeu o jogador ${player.nome}***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                        .setFooter({ text: `Card [${playersReceived}/3]`})
                        .setImage(player.foto_card)
                        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                        interaction.editReply({ embeds: [_displayPlayerEmbed], components: [], files: []});
                    };

                    if (index === players.length - 1) {
                        setTimeout(async() => {
                            const bestPlayer = players.reduce((prev, current) => (prev.overall > current.overall) ? prev : current);
                            const receivedPlayersEmbed = new EmbedBuilder()
                            .setTitle(`⚪ DreemyCards • Pack Raro concluído`)
                            .setColor(PACK_COLORS.raro)
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                            .setFooter({ text: PACK_FOOTER });
                            for (const receivedPlayer of players) {
                                const toResolvePrice = calculatePlayer(receivedPlayer, "compra"); const resolved = toResolvePrice.format;
                                totalMoneyReceived += toResolvePrice.value;
                                receivedPlayersEmbed.addFields({
                                    name: `${receivedPlayer.nome} (${receivedPlayer.overall} - ${receivedPlayer.raridade})`,
                                    value: `**${resolved}**`
                                });
                                receivedPlayersEmbed.setDescription(`\`Valor total:\` ${totalMoneyReceived.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR' })}`);
                            };
                            
                            interaction.editReply({ embeds: [receivedPlayersEmbed] });
                        }, updateTime);
                    };
                };
            };

            if(selectMenuInteraction.values[0] === 'pack_epico') {
                interaction.editReply({ content: `\`Processando Requisição...\``, components: [], embeds: []});
                const price = await definePrice("épico"); const diff = price - findUser.money;
                if(findUser.money < price) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não possui dinheiro suficiente para comprar este pacote, você precisa de mais ${diff.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR'})}.**`, components: [], embeds: []})
                const raridades_chances = await calculateRaridades("épico");
                const players = await generatePlayers(raridades_chances, client, 4);
                if (!await chargePackAndAwardPlayers(client, interaction.user.id, price, players.map((player) => ({ id: player.id, resaleValue: calculatePlayer(player, "venda").value })))) {
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não possui dinheiro suficiente para comprar este pacote.**`, components: [], embeds: []});
                }
                let playersReceived = 0; let updateTime = 5000; let totalMoneyReceived = 0;
                const _startingRevealEmbed = new EmbedBuilder()
                .setTitle(`DreemyCards | Pacote Épico`)
                .setColor(PACK_COLORS.epico)
                .setDescription(`⏳ **A revelação começa em alguns segundos...**\n\n` +
                    `As cartas serão mostradas uma por uma.\n` +
                    `♻️ Cartas repetidas são vendidas automaticamente.`)
                .setFooter({ text: PACK_FOOTER })
                .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                await interaction.editReply({ content: `<@${interaction.user.id}>`, components: [], embeds: [_startingRevealEmbed]});
                
                for (const [index, player] of players.entries()) {
                    playersReceived++; 
                    await new Promise(resolve => setTimeout(resolve, updateTime));
                    if(findUser.elenco.includes(player.id)) {
                        const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                        const autoVendaResolve = await calculatePlayer(player, "venda"); const resolvedPriceVenda = autoVendaResolve.format;
                        const _repeatPlayerEmbed = new EmbedBuilder()
                        .setTitle(`DreemyCards | Pacote Épico`)
                        .setColor(PACK_COLORS.epico)
                        .setDescription(`__***Você já possui este jogador no elenco (${player.nome})***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                        .setFooter({ text: `Card [${playersReceived}/4]` })
                        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                        interaction.editReply({ embeds: [_repeatPlayerEmbed], components: [], files: []});
                    } else {
                        const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                        const _displayPlayerEmbed = new EmbedBuilder()
                        .setTitle(`DreemyCards | Pacote Épico`)
                        .setColor(PACK_COLORS.epico)
                        .setDescription(`__***Você recebeu o jogador ${player.nome}***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                        .setFooter({ text: `Card [${playersReceived}/4]`})
                        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                        interaction.editReply({ embeds: [_displayPlayerEmbed], components: [], files: []});
                    };

                    if (index === players.length - 1) {
                        setTimeout(async() => {
                            const bestPlayer = players.reduce((prev, current) => (prev.overall > current.overall) ? prev : current);
                            const receivedPlayersEmbed = new EmbedBuilder()
                            .setTitle(`🟡 DreemyCards • Pack Épico concluído`)
                            .setColor(PACK_COLORS.epico)
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                            .setFooter({ text: PACK_FOOTER });
                            for (const receivedPlayer of players) {
                                const toResolvePrice = calculatePlayer(receivedPlayer, "compra"); const resolved = toResolvePrice.format;
                                totalMoneyReceived += toResolvePrice.value;
                                receivedPlayersEmbed.addFields({
                                    name: `${receivedPlayer.nome} (${receivedPlayer.overall} - ${receivedPlayer.raridade})`,
                                    value: `**${resolved}**`
                                });
                                receivedPlayersEmbed.setDescription(`\`Valor total:\` ${totalMoneyReceived.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR' })}`);
                            };
                            
                            interaction.editReply({ embeds: [receivedPlayersEmbed] });
                        }, updateTime);
                    };
                };
            };

            if(selectMenuInteraction.values[0] === 'pack_lendario') {
                interaction.editReply({ content: `\`Processando Requisição...\``, components: [], embeds: []});
                const price = await definePrice("lendário"); const diff = price - findUser.money;
                if(findUser.money < price) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não possui dinheiro suficiente para comprar este pacote, você precisa de mais ${diff.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR'})}.**`, components: [], embeds: []})
                const raridades_chances = await calculateRaridades("lendário");
                const players = await generatePlayers(raridades_chances, client, 5);
                if (!await chargePackAndAwardPlayers(client, interaction.user.id, price, players.map((player) => ({ id: player.id, resaleValue: calculatePlayer(player, "venda").value })))) {
                    return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não possui dinheiro suficiente para comprar este pacote.**`, components: [], embeds: []});
                }
                let playersReceived = 0; let updateTime = 5000; let totalMoneyReceived = 0;
                const _startingRevealEmbed = new EmbedBuilder()
                .setTitle(`DreemyCards | Pacote Lendário`)
                .setColor(PACK_COLORS.lendario)
                .setDescription(`⏳ **A revelação começa em alguns segundos...**\n\n` +
                    `As cartas serão mostradas uma por uma.\n` +
                    `♻️ Cartas repetidas são vendidas automaticamente.`)
                .setFooter({ text: PACK_FOOTER })
                .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                await interaction.editReply({ content: `<@${interaction.user.id}>`, components: [], embeds: [_startingRevealEmbed]});
                
                for (const [index, player] of players.entries()) {
                    playersReceived++; 
                    await new Promise(resolve => setTimeout(resolve, updateTime));
                    if(findUser.elenco.includes(player.id)) {
                        const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                        const autoVendaResolve = await calculatePlayer(player, "venda"); const resolvedPriceVenda = autoVendaResolve.format;
                        const _repeatPlayerEmbed = new EmbedBuilder()
                        .setTitle(`DreemyCards | Pacote Lendário`)
                        .setColor(PACK_COLORS.lendario)
                        .setDescription(`__***Você já possui este jogador no elenco (${player.nome})***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                        .setFooter({ text: `Card [${playersReceived}/5]` })
                        .setImage(player.foto_card)
                        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                        interaction.editReply({ embeds: [_repeatPlayerEmbed], components: [], attachments: []});
                    } else {
                        const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                        const _displayPlayerEmbed = new EmbedBuilder()
                        .setTitle(`DreemyCards | Pacote Lendário`)
                        .setColor(PACK_COLORS.lendario)
                        .setDescription(`__***Você recebeu o jogador ${player.nome}***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                        .setFooter({ text: `Card [${playersReceived}/5]`})
                        .setImage(player.foto_card)
                        .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                        interaction.editReply({ embeds: [_displayPlayerEmbed], components: [], attachments: []});
                    };

                    if (index === players.length - 1) {
                        setTimeout(async() => {
                            const bestPlayer = players.reduce((prev, current) => (prev.overall > current.overall) ? prev : current);
                            const receivedPlayersEmbed = new EmbedBuilder()
                            .setTitle(`🟣 DreemyCards • Pack Lendário concluído`)
                            .setColor(PACK_COLORS.lendario)
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                            .setFooter({ text: PACK_FOOTER });
                            for (const receivedPlayer of players) {
                                const toResolvePrice = calculatePlayer(receivedPlayer, "compra"); const resolved = toResolvePrice.format;
                                totalMoneyReceived += toResolvePrice.value;
                                receivedPlayersEmbed.addFields({
                                    name: `${receivedPlayer.nome} (${receivedPlayer.overall} - ${receivedPlayer.raridade})`,
                                    value: `**${resolved}**`
                                });
                                receivedPlayersEmbed.setDescription(`\`Valor total:\` ${totalMoneyReceived.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR' })}`);
                            };
                            
                            interaction.editReply({ embeds: [receivedPlayersEmbed], attachments: [] });
                        }, updateTime);
                    };
                };
            };

            if(selectMenuInteraction.values[0] === 'pack_daily_common') {
                const cooldownTime = 24 * 60 * 60 * 1000; const lastCommandUsage = Number(findUser.dailyCommonCooldown);
                if(await claimCooldown(client, interaction.user.id, "dailyCommonCooldown", cooldownTime)) {
                    interaction.editReply({ content: `\`Processando Requisição...\``, components: [], embeds: []});
                    const raridades_chances = await calculateRaridades("bronze");
                    const players = await generatePlayers(raridades_chances, client, 3);
                    let playersReceived = 0; let updateTime = 5000; let totalMoneyReceived = 0;
                    const bronzePackAttachment = new AttachmentBuilder(path.join(process.cwd(), "assets", "bronze-pack.png"), { name: "bronze-pack.png" });
                    const _startingRevealEmbed = new EmbedBuilder()
                    .setTitle(`DreemyCards | Pacote Bronze`)
                    .setColor(PACK_COLORS.bronze)
                    .setDescription(`⏳ **A revelação começa em alguns segundos...**\n\n` +
                        `As cartas serão mostradas uma por uma.\n` +
                        `♻️ Cartas repetidas são vendidas automaticamente.`)
                    .setImage("attachment://bronze-pack.png")
                    .setFooter({ text: PACK_FOOTER })
                    .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                    await interaction.editReply({ content: `<@${interaction.user.id}>`, components: [], embeds: [_startingRevealEmbed], files: [bronzePackAttachment]});
                    
                    for (const [index, player] of players.entries()) {
                        playersReceived++; 
                        await new Promise(resolve => setTimeout(resolve, updateTime));
                        if(findUser.elenco.includes(player.id)) {
                            const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                            const autoVendaResolve = await calculatePlayer(player, "venda"); const resolvedPriceVenda = autoVendaResolve.format;
                            await addPackPlayer(client, interaction.user.id, player.id, autoVendaResolve.value);
                            const _repeatPlayerEmbed = new EmbedBuilder()
                            .setTitle(`DreemyCards | Pacote Bronze`)
                            .setColor(PACK_COLORS.bronze)
                            .setDescription(`__***Você já possui este jogador no elenco (${player.nome})***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                            .setFooter({ text: `Card [${playersReceived}/3]` })
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                            interaction.editReply({ embeds: [_repeatPlayerEmbed], components: [], attachments: []});
                        } else {
                            const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                            await addPackPlayer(client, interaction.user.id, player.id, 0);
                            const _displayPlayerEmbed = new EmbedBuilder()
                            .setTitle(`DreemyCards | Pacote Bronze`)
                            .setColor(PACK_COLORS.bronze)
                            .setDescription(`__***Você recebeu o jogador ${player.nome}***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                            .setFooter({ text: `Card [${playersReceived}/3]`})
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                            interaction.editReply({ embeds: [_displayPlayerEmbed], components: [], attachments: []});
                        };
    
                        if (index === players.length - 1) {
                            setTimeout(async() => {
                                const bestPlayer = players.reduce((prev, current) => (prev.overall > current.overall) ? prev : current);
                                const receivedPlayersEmbed = new EmbedBuilder()
                                .setTitle(`🟤 DreemyCards • Pack Bronze concluído`)
                                .setColor(PACK_COLORS.bronze)
                                .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                                .setFooter({ text: PACK_FOOTER });
                                for (const receivedPlayer of players) {
                                    const toResolvePrice = calculatePlayer(receivedPlayer, "compra"); const resolved = toResolvePrice.format;
                                    totalMoneyReceived += toResolvePrice.value;
                                    receivedPlayersEmbed.addFields({
                                        name: `${receivedPlayer.nome} (${receivedPlayer.overall} - ${receivedPlayer.raridade})`,
                                        value: `**${resolved}**`
                                    });
                                    receivedPlayersEmbed.setDescription(`\`Valor total:\` ${totalMoneyReceived.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR' })}`);
                                };
  
                                
                                interaction.editReply({ embeds: [receivedPlayersEmbed], attachments: [] });
                            }, updateTime);
                        };
                    };
                } else {
                    const remainingTime = this.getTimeRemaining(lastCommandUsage, cooldownTime);
                    const days = Math.floor(remainingTime / 86400000); 
                    const hours = Math.floor((remainingTime % 86400000) / 3600000); 
                    const minutes = Math.floor((remainingTime % 3600000) / 60000);
                    const seconds = Math.floor((remainingTime % 60000) / 1000);
                    let resolvedT;
                    if (days > 0) {
                      resolvedT = `${days} dias, ${hours} horas, ${minutes} minutos e ${seconds} segundos`;
                    } else if (hours > 0) {
                      resolvedT = `${hours} horas, ${minutes} minutos e ${seconds} segundos`;
                    } else if (minutes > 0) {
                      resolvedT = `${minutes} minutos e ${seconds} segundos`;
                    } else {
                      resolvedT = `${seconds} segundos`;
                    }
                    
                    interaction.editReply({
                      content: `<:Negado:1023390188782751836> | **Você não pode usar este comando no momento, você está em cooldown**: \`${resolvedT}\`.`,
                      components: [],
                      embeds: [],
                    });
                };
            };

            if(selectMenuInteraction.values[0] === 'pack_daily_assinante') {
                const cooldownTime = 24 * 60 * 60 * 1000; const lastCommandUsage = Number(findUser.dailyAssinanteCooldown);
                if(await claimCooldown(client, interaction.user.id, "dailyAssinanteCooldown", cooldownTime)) {
                    interaction.editReply({ content: `\`Processando Requisição...\``, components: [], embeds: []});
                    const vantages = findUser.vantages as Record<string, unknown>;
                    if(vantages.premium === false) return interaction.editReply({ embeds: [], content: `<:Negado:1023390188782751836> | **Você não possui a funcionalidade __assinante__ ativa, compre essa vantagem no nosso servidor oficial**.`})
                    const raridades_chances = await calculateRaridades("raro");
                    const players = await generatePlayers(raridades_chances, client, 3);
                    let playersReceived = 0; let updateTime = 5000; let totalMoneyReceived = 0;
                    const _startingRevealEmbed = new EmbedBuilder()
                    .setTitle(`DreemyCards | Pacote Raro`)
                    .setColor(PACK_COLORS.raro)
                    .setDescription(`⏳ **A revelação começa em alguns segundos...**\n\n` +
                        `As cartas serão mostradas uma por uma.\n` +
                        `♻️ Cartas repetidas são vendidas automaticamente.`)
                    .setFooter({ text: PACK_FOOTER })
                    .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                    await interaction.editReply({ content: `<@${interaction.user.id}>`, components: [], embeds: [_startingRevealEmbed]});
                    
                    for (const [index, player] of players.entries()) {
                        playersReceived++; 
                        await new Promise(resolve => setTimeout(resolve, updateTime));
                        if(findUser.elenco.includes(player.id)) {
                            const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                            const autoVendaResolve = await calculatePlayer(player, "venda"); const resolvedPriceVenda = autoVendaResolve.format;
                            await addPackPlayer(client, interaction.user.id, player.id, autoVendaResolve.value);
                            const _repeatPlayerEmbed = new EmbedBuilder()
                            .setTitle(`DreemyCards | Pacote Raro`)
                            .setColor(PACK_COLORS.raro)
                            .setDescription(`__***Você já possui este jogador no elenco (${player.nome})***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                            .setFooter({ text: `Card [${playersReceived}/3]` })
                            .setImage(player.foto_card)
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                            interaction.editReply({ embeds: [_repeatPlayerEmbed], components: []});
                        } else {
                            const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                            await addPackPlayer(client, interaction.user.id, player.id, 0);
                            const _displayPlayerEmbed = new EmbedBuilder()
                            .setTitle(`DreemyCards | Pacote Raro`)
                            .setColor(PACK_COLORS.raro)
                            .setDescription(`__***Você recebeu o jogador ${player.nome}***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                            .setFooter({ text: `Card [${playersReceived}/3]`})
                            .setImage(player.foto_card)
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                            interaction.editReply({ embeds: [_displayPlayerEmbed], components: []});
                        };
    
                        if (index === players.length - 1) {
                            setTimeout(async() => {
                                const bestPlayer = players.reduce((prev, current) => (prev.overall > current.overall) ? prev : current);
                                const receivedPlayersEmbed = new EmbedBuilder()
                                .setTitle(`⚪ DreemyCards • Pack Raro concluído`)
                                .setColor(PACK_COLORS.raro)
                                .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                                .setFooter({ text: PACK_FOOTER });
                                for (const receivedPlayer of players) {
                                    const toResolvePrice = calculatePlayer(receivedPlayer, "compra"); const resolved = toResolvePrice.format;
                                    totalMoneyReceived += toResolvePrice.value;
                                    receivedPlayersEmbed.addFields({
                                        name: `${receivedPlayer.nome} (${receivedPlayer.overall} - ${receivedPlayer.raridade})`,
                                        value: `**${resolved}**`
                                    });
                                    receivedPlayersEmbed.setImage(bestPlayer.foto_card)
                                    receivedPlayersEmbed.setDescription(`\`Valor total:\` ${totalMoneyReceived.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR' })}`);
                                };
  
                                
                                interaction.editReply({ embeds: [receivedPlayersEmbed] });
                            }, updateTime);
                        };
                    };
                } else {
                    const remainingTime = this.getTimeRemaining(lastCommandUsage, cooldownTime);
                    const days = Math.floor(remainingTime / 86400000); 
                    const hours = Math.floor((remainingTime % 86400000) / 3600000); 
                    const minutes = Math.floor((remainingTime % 3600000) / 60000);
                    const seconds = Math.floor((remainingTime % 60000) / 1000);
                    let resolvedT;
                    if (days > 0) {
                      resolvedT = `${days} dias, ${hours} horas, ${minutes} minutos e ${seconds} segundos`;
                    } else if (hours > 0) {
                      resolvedT = `${hours} horas, ${minutes} minutos e ${seconds} segundos`;
                    } else if (minutes > 0) {
                      resolvedT = `${minutes} minutos e ${seconds} segundos`;
                    } else {
                      resolvedT = `${seconds} segundos`;
                    }
                    
                    interaction.editReply({
                      content: `<:Negado:1023390188782751836> | **Você não pode usar este comando no momento, você está em cooldown**: \`${resolvedT}\`.`,
                      components: [],
                      embeds: [],
                    });
                };
            };

            if(selectMenuInteraction.values[0] === 'pack_daily_booster') {
                const cooldownTime = 24 * 60 * 60 * 1000; const lastCommandUsage = Number(findUser.dailyBoosterCooldown);
                if(await claimCooldown(client, interaction.user.id, "dailyBoosterCooldown", cooldownTime)) {
                    interaction.editReply({ content: `\`Processando Requisição...\``, components: [], embeds: []});
                    const vantages = findUser.vantages as Record<string, unknown>;
                    if(vantages.booster === false) return interaction.editReply({ embeds: [], content: `<:Negado:1023390188782751836> | **Você não possui a funcionalidade __booster__ ativa, dê boost em nosso servidor oficial para receber a vantagem**.`})
                    const raridades_chances = await calculateRaridades("bronze");
                    const players = await generatePlayers(raridades_chances, client, 3);
                    let playersReceived = 0; let updateTime = 5000; let totalMoneyReceived = 0;
                    const bronzePackAttachment = new AttachmentBuilder(path.join(process.cwd(), "assets", "bronze-pack.png"), { name: "bronze-pack.png" });
                    const _startingRevealEmbed = new EmbedBuilder()
                    .setTitle(`DreemyCards | Pacote Bronze`)
                    .setColor(PACK_COLORS.bronze)
                    .setDescription(`*Seu pack será aberto em 5 segundos...*\n\n\n:warning: | ***__Jogadores repetidos serão vendidos automaticamente__***`)
                    .setImage("attachment://bronze-pack.png")
                    .setFooter({ text: PACK_FOOTER })
                    .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                    await interaction.editReply({ content: `<@${interaction.user.id}>`, components: [], embeds: [_startingRevealEmbed], files: [bronzePackAttachment]});
                    
                    for (const [index, player] of players.entries()) {
                        playersReceived++; 
                        await new Promise(resolve => setTimeout(resolve, updateTime));
                        if(findUser.elenco.includes(player.id)) {
                            const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                            const autoVendaResolve = await calculatePlayer(player, "venda"); const resolvedPriceVenda = autoVendaResolve.format;
                            await addPackPlayer(client, interaction.user.id, player.id, autoVendaResolve.value);
                            const _repeatPlayerEmbed = new EmbedBuilder()
                            .setTitle(`DreemyCards | Pacote Bronze`)
                            .setColor(PACK_COLORS.bronze)
                            .setDescription(`__***Você já possui este jogador no elenco (${player.nome})***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                            .setFooter({ text: `Card [${playersReceived}/3]` })
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                            interaction.editReply({ embeds: [_repeatPlayerEmbed], components: []});
                        } else {
                            const toResolvePrice = await calculatePlayer(player, "compra"); const resolvedPrice = toResolvePrice.format;
                            await addPackPlayer(client, interaction.user.id, player.id, 0);
                            const _displayPlayerEmbed = new EmbedBuilder()
                            .setTitle(`DreemyCards | Pacote Bronze`)
                            .setColor(PACK_COLORS.bronze)
                            .setDescription(`__***Você recebeu o jogador ${player.nome}***__ \n\n \`Habilidade:\` **${player.habilidade}**\n \`Posição:\` **${resolvePlayerPosition(player)}**\n \`Evento:\`**${player.evento}**\n \`Valor:\` **${resolvedPrice}**`)
                            .setFooter({ text: `Card [${playersReceived}/3]`})
                            .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);
                            interaction.editReply({ embeds: [_displayPlayerEmbed], components: []});
                        };
    
                        if (index === players.length - 1) {
                            setTimeout(async() => {
                                const bestPlayer = players.reduce((prev, current) => (prev.overall > current.overall) ? prev : current);
                                const receivedPlayersEmbed = new EmbedBuilder()
                                .setTitle(`🟤 DreemyCards • Pack Bronze concluído`)
                                .setColor(PACK_COLORS.bronze)
                                .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`)
                                .setFooter({ text: PACK_FOOTER });
                                for (const receivedPlayer of players) {
                                    const toResolvePrice = calculatePlayer(receivedPlayer, "compra"); const resolved = toResolvePrice.format;
                                    totalMoneyReceived += toResolvePrice.value;
                                    receivedPlayersEmbed.addFields({
                                        name: `${receivedPlayer.nome} (${receivedPlayer.overall} - ${receivedPlayer.raridade})`,
                                        value: `**${resolved}**`
                                    });
                                    receivedPlayersEmbed.setDescription(`\`Valor total:\` ${totalMoneyReceived.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR' })}`);
                                };
  
                                
                                interaction.editReply({ embeds: [receivedPlayersEmbed] });
                            }, updateTime);
                        };
                    };
                } else {
                    const remainingTime = this.getTimeRemaining(lastCommandUsage, cooldownTime);
                    const days = Math.floor(remainingTime / 86400000); 
                    const hours = Math.floor((remainingTime % 86400000) / 3600000); 
                    const minutes = Math.floor((remainingTime % 3600000) / 60000);
                    const seconds = Math.floor((remainingTime % 60000) / 1000);
                    let resolvedT;
                    if (days > 0) {
                      resolvedT = `${days} dias, ${hours} horas, ${minutes} minutos e ${seconds} segundos`;
                    } else if (hours > 0) {
                      resolvedT = `${hours} horas, ${minutes} minutos e ${seconds} segundos`;
                    } else if (minutes > 0) {
                      resolvedT = `${minutes} minutos e ${seconds} segundos`;
                    } else {
                      resolvedT = `${seconds} segundos`;
                    }
                    
                    interaction.editReply({
                      content: `<:Negado:1023390188782751836> | **Você não pode usar este comando no momento, você está em cooldown**: \`${resolvedT}\`.`,
                      components: [],
                      embeds: [],
                    });
                };
            };
             
        });
    }
}
