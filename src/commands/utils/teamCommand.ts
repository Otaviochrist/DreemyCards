import { Message, AttachmentBuilder, EmbedBuilder, ChatInputCommandInteraction } from 'discord.js';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { calculateTeamPlayers, resolvePlayers } from '../../controllers/playersManager';
import { listMatchesForUser, recordForUser } from '../../controllers/matchHistory';

export default class extends Command {
    constructor() { super('time', 'Veja seu atual time no DreemyCards', ['SendMessages']) };
    buildCommand() {
        this.builder
            .setDMPermission(false)
            .addUserOption((option) => option
                .setName("usuario").setDescription("Mencione um usuário para ver o time.").setRequired(false))
    };

    async calcularTotalHabilidade(jogador: any): Promise<number> { let totalHabilidade = 0; if (jogador.ca !== "000000") totalHabilidade += Number(jogador.ca.habilidade); if (jogador.p[0] !== "000000") totalHabilidade += Number(jogador.p[0].habilidade); if (jogador.p[1] !== "000000") totalHabilidade += Number(jogador.p[1].habilidade); if (jogador.mc[0] !== "000000") totalHabilidade += Number(jogador.mc[0].habilidade); if (jogador.mc[1] !== "000000") totalHabilidade += Number(jogador.mc[1].habilidade); if (jogador.mc[2] !== "000000") totalHabilidade += Number(jogador.mc[2].habilidade); if (jogador.zag[0] !== "000000") totalHabilidade += Number(jogador.zag[0].habilidade); if (jogador.zag[1] !== "000000") totalHabilidade += Number(jogador.zag[1].habilidade); if (jogador.zag[2] !== "000000") totalHabilidade += Number(jogador.zag[2].habilidade); if (jogador.zag[3] !== "000000") totalHabilidade += Number(jogador.zag[3].habilidade); if (jogador.gol !== "000000") totalHabilidade += Number(jogador.gol.habilidade); return totalHabilidade; }


    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        await interaction.deferReply({ ephemeral: false });
        const user = interaction.options.getUser('usuario');
        let requestedUser;

        if (user) {
            const player: any = await client.prisma.dreemycards_users.findUnique({ where: { id: user.id } });
            if (!player) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, o usuário precisa criar um time utilizando \`/registrar\`.**` });
            requestedUser = player;
        } else {
            const player: any = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
            if (!player) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**`});
            requestedUser = player;
        };

        const player = requestedUser;
        const canvas = createCanvas(480, 480); const ctx = canvas.getContext('2d');
        const mainImage = await loadImage("https://media.discordapp.net/attachments/1128116206549872650/1132468378469138492/Campo_Dreemy.png?width=479&height=480");
        ctx.drawImage(mainImage, 0, 0);

        // CENTRO AVANTE
        if (player.jogadores.ca !== "000000") {
            const centroavante = await loadImage(`${player.jogadores.ca.foto_card}`);
            const scaledWidth_centroavante = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_centroavante = (scaledWidth_centroavante / centroavante.width) * centroavante.height; // Calcula a altura proporcional
            ctx.drawImage(centroavante, 193, -3, scaledWidth_centroavante, scaledHeight_centroavante);
        } else {
            const centroavante = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_centroavante = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_centroavante = (scaledWidth_centroavante / centroavante.width) * centroavante.height; // Calcula a altura proporcional
            ctx.drawImage(centroavante, 193, -3, scaledWidth_centroavante, scaledHeight_centroavante);
        }
        // PONTA 1 (ESQ).

        if (player.jogadores.p[0] !== "000000") {
            const ponta1 = await loadImage(`${player.jogadores.p[0].foto_card}`);
            const scaledWidth_ponta1 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_ponta1 = (scaledWidth_ponta1 / ponta1.width) * ponta1.height; // Calcula a altura proporcional
            ctx.drawImage(ponta1, 57, 1, scaledWidth_ponta1, scaledHeight_ponta1);
        } else {
            const ponta1 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_ponta1 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_ponta1 = (scaledWidth_ponta1 / ponta1.width) * ponta1.height; // Calcula a altura proporcional
            ctx.drawImage(ponta1, 57, 1, scaledWidth_ponta1, scaledHeight_ponta1);
        }
        // PONTA 2 (DIR).

        if (player.jogadores.p[1] !== "000000") {
            const ponta2 = await loadImage(`${player.jogadores.p[1].foto_card}`);
            const scaledWidth_ponta2 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_ponta2 = (scaledWidth_ponta2 / ponta2.width) * ponta2.height; // Calcula a altura proporcional
            ctx.drawImage(ponta2, 328, 0, scaledWidth_ponta2, scaledHeight_ponta2);
        } else {
            const ponta2 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_ponta2 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_ponta2 = (scaledWidth_ponta2 / ponta2.width) * ponta2.height; // Calcula a altura proporcional
            ctx.drawImage(ponta2, 328, 0, scaledWidth_ponta2, scaledHeight_ponta2);
        };
        // MEIO CAMPO 1

        if (player.jogadores.mc[0] !== "000000") {
            const meiocampo1 = await loadImage(`${player.jogadores.mc[0].foto_card}`);
            const scaledWidth_meiocampo1 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_meiocampo1 = (scaledWidth_meiocampo1 / meiocampo1.width) * meiocampo1.height; // Calcula a altura proporcional
            ctx.drawImage(meiocampo1, 63, 128, scaledWidth_meiocampo1, scaledHeight_meiocampo1);
        } else {
            const meiocampo1 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_meiocampo1 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_meiocampo1 = (scaledWidth_meiocampo1 / meiocampo1.width) * meiocampo1.height; // Calcula a altura proporcional
            ctx.drawImage(meiocampo1, 63, 128, scaledWidth_meiocampo1, scaledHeight_meiocampo1);
        };
        // MEIO CAMPO 2

        if (player.jogadores.mc[1] !== "000000") {
            const meiocampo2 = await loadImage(`${player.jogadores.mc[1].foto_card}`);
            const scaledWidth_meiocampo2 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_meiocampo2 = (scaledWidth_meiocampo2 / meiocampo2.width) * meiocampo2.height; // Calcula a altura proporcional
            ctx.drawImage(meiocampo2, 193, 130, scaledWidth_meiocampo2, scaledHeight_meiocampo2);
        } else {
            // 193, 123
            const meiocampo2 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_meiocampo2 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_meiocampo2 = (scaledWidth_meiocampo2 / meiocampo2.width) * meiocampo2.height; // Calcula a altura proporcional
            ctx.drawImage(meiocampo2, 193, 130, scaledWidth_meiocampo2, scaledHeight_meiocampo2);
        };
        // MEIO CAMPO 3

        if (player.jogadores.mc[2] !== "000000") {
            const meiocampo3 = await loadImage(`${player.jogadores.mc[2].foto_card}`);
            const scaledWidth_meiocampo3 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_meiocampo3 = (scaledWidth_meiocampo3 / meiocampo3.width) * meiocampo3.height; // Calcula a altura proporcional
            ctx.drawImage(meiocampo3, 310, 128, scaledWidth_meiocampo3, scaledHeight_meiocampo3);
        } else {
            const meiocampo3 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_meiocampo3 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_meiocampo3 = (scaledWidth_meiocampo3 / meiocampo3.width) * meiocampo3.height; // Calcula a altura proporcional
            ctx.drawImage(meiocampo3, 310, 128, scaledWidth_meiocampo3, scaledHeight_meiocampo3);
        };
        // ZAGUEIRO 1

        if (player.jogadores.zag[0] !== "000000") {
            const zagueiro1 = await loadImage(`${player.jogadores.zag[0].foto_card}`);
            const scaledWidth_zagueiro1 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_zagueiro1 = (scaledWidth_zagueiro1 / zagueiro1.width) * zagueiro1.height; // Calcula a altura proporcional
            ctx.drawImage(zagueiro1, 1, 267, scaledWidth_zagueiro1, scaledHeight_zagueiro1);
        } else {
            const zagueiro1 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_zagueiro1 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_zagueiro1 = (scaledWidth_zagueiro1 / zagueiro1.width) * zagueiro1.height; // Calcula a altura proporcional
            ctx.drawImage(zagueiro1, 1, 267, scaledWidth_zagueiro1, scaledHeight_zagueiro1);
        };
        // ZAGUEIRO 2

        if (player.jogadores.zag[1] !== "000000") {
            const zagueiro2 = await loadImage(`${player.jogadores.zag[1].foto_card}`);
            const scaledWidth_zagueiro2 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_zagueiro2 = (scaledWidth_zagueiro2 / zagueiro2.width) * zagueiro2.height; // Calcula a altura proporcional
            ctx.drawImage(zagueiro2, 112, 245, scaledWidth_zagueiro2, scaledHeight_zagueiro2);
        } else {
            const zagueiro2 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_zagueiro2 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_zagueiro2 = (scaledWidth_zagueiro2 / zagueiro2.width) * zagueiro2.height; // Calcula a altura proporcional
            ctx.drawImage(zagueiro2, 112, 245, scaledWidth_zagueiro2, scaledHeight_zagueiro2);
        };
        // ZAGUEIRO 3

        if (player.jogadores.zag[2] !== "000000") {
            const zagueiro3 = await loadImage(`${player.jogadores.zag[2].foto_card}`);
            const scaledWidth_zagueiro3 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_zagueiro3 = (scaledWidth_zagueiro3 / zagueiro3.width) * zagueiro3.height; // Calcula a altura proporcional
            ctx.drawImage(zagueiro3, 261, 245, scaledWidth_zagueiro3, scaledHeight_zagueiro3);
        } else {
            const zagueiro3 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_zagueiro3 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_zagueiro3 = (scaledWidth_zagueiro3 / zagueiro3.width) * zagueiro3.height; // Calcula a altura proporcional
            ctx.drawImage(zagueiro3, 261, 245, scaledWidth_zagueiro3, scaledHeight_zagueiro3);
        };
        // ZAGUEIRO 4

        if (player.jogadores.zag[3] !== "000000") {
            const zagueiro4 = await loadImage(`${player.jogadores.zag[3].foto_card}`);
            const scaledWidth_zagueiro4 = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_zagueiro4 = (scaledWidth_zagueiro4 / zagueiro4.width) * zagueiro4.height; // Calcula a altura proporcional
            ctx.drawImage(zagueiro4, 383, 268, scaledWidth_zagueiro4, scaledHeight_zagueiro4);
        } else {
            const zagueiro4 = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_zagueiro4 = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_zagueiro4 = (scaledWidth_zagueiro4 / zagueiro4.width) * zagueiro4.height; // Calcula a altura proporcional
            ctx.drawImage(zagueiro4, 383, 268, scaledWidth_zagueiro4, scaledHeight_zagueiro4);
        };
        // GOLEIRO

        if (player.jogadores.gol !== "000000") {
            const goleiro = await loadImage(`${player.jogadores.gol.foto_card}`);
            const scaledWidth_goleiro = 100; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_goleiro = (scaledWidth_goleiro / goleiro.width) * goleiro.height; // Calcula a altura proporcional
            ctx.drawImage(goleiro, 193, 351, scaledWidth_goleiro, scaledHeight_goleiro);
        } else {
            const goleiro = await loadImage(`https://media.discordapp.net/attachments/1128116206549872650/1132468091603918868/background-remove.png?width=142&height=185`);
            const scaledWidth_goleiro = 105; // Defina a largura desejada para a imagem redimensionada
            const scaledHeight_goleiro = (scaledWidth_goleiro / goleiro.width) * goleiro.height; // Calcula a altura proporcional
            ctx.drawImage(goleiro, 193, 351, scaledWidth_goleiro, scaledHeight_goleiro);
        }

        const buffer = canvas.toBuffer('image/png');
        const resolve = resolvePlayers(client, requestedUser);
        const attach = new AttachmentBuilder(buffer, { name: "resolvedImage.png" });
        const resolve2 = resolve.noArgumentEmbed.setImage(`attachment://resolvedImage.png`);
        const totalHabilidade = await this.calcularTotalHabilidade(player.jogadores);
        const totalValue = await calculateTeamPlayers(player.jogadores);
        const matches = await listMatchesForUser(client, player.id, 50);
        const record = recordForUser(matches, player.id);
        resolve.noArgumentEmbed.addFields(
            { name: "Habilidade total", value: `\`${totalHabilidade}\``, inline: true },
            { name: "Valor total", value: `\`${totalValue}\``, inline: true },
            { name: "Recorde", value: `\`${record.wins}V ${record.draws}E ${record.losses}D\``, inline: true },
        );
        return interaction.editReply({ embeds: [resolve.noArgumentEmbed], files: [attach] });

    };
};