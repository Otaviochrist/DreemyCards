import { ChatInputCommandInteraction } from 'discord.js';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';
import { resolvePlayer_1 } from '../../controllers/playersManager';

export default class extends Command {
    constructor() {
        super('position', 'Altere as posições do seu time.', ['SendMessages']);
    }

    buildCommand() {
        const positionChoices = [
            { name: 'Goleiro', value: 'goleiro' },
            { name: 'Ponta Esquerda', value: 'ponta_esquerda' },
            { name: 'Ponta Direita', value: 'ponta_direita' },
            { name: 'Zagueiro 1', value: 'zagueiro_1' },
            { name: 'Zagueiro 2', value: 'zagueiro_2' },
            { name: 'Zagueiro 3', value: 'zagueiro_3' },
            { name: 'Zagueiro 4', value: 'zagueiro_4' },
            { name: 'Meio Campo 1', value: 'meio_campo_1' },
            { name: 'Meio Campo 2', value: 'meio_campo_2' },
            { name: 'Meio Campo 3', value: 'meio_campo_3' },
            { name: 'Centro Avante', value: 'centro_avante' },
        ] as const;
        this.builder
            .setDMPermission(false)
            .addSubcommand(subcommand =>
                subcommand
                    .setName('set')
                    .setDescription('Defina as posições do time')
                    .addStringOption(option =>
                        option
                            .setName('posicao')
                            .setDescription('Posição do jogador')
                            .setRequired(true)
                            .addChoices(...positionChoices)
                    )
                    .addStringOption(option =>
                        option
                            .setName('nome_jogador')
                            .setDescription('Nome do jogador')
                            .setRequired(true)
                    )
            )
            .addSubcommand(subcommand =>
                subcommand
                    .setName('reset')
                    .setDescription('Limpe uma posição do time')
                    .addStringOption(option =>
                        option
                            .setName('posicao')
                            .setDescription('Posição a limpar')
                            .setRequired(true)
                            .addChoices(...positionChoices)
                    )
            );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const subCommand = interaction.options.getSubcommand();
        const position_id = interaction.options.getString('posicao', true);
        const findUser: any = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }});
        if(!findUser) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**`, ephemeral: true });

        const reply = (content: string) => interaction.reply({ content, ephemeral: true });

        try {
        if (subCommand === "reset") {
            const updatedJogadores = { ...findUser.jogadores };
    
            switch (position_id) {
                case "goleiro":
                    updatedJogadores.gol = "000000";
                    break;
                case "zagueiro_1":
                case "zagueiro_2":
                case "zagueiro_3":
                case "zagueiro_4":
                    const prsd = parseInt(position_id.charAt(position_id.length - 1), 10) - 1;
                    updatedJogadores.zag[prsd] = "000000";
                    break;
                case "meio_campo_1":
                case "meio_campo_2":
                case "meio_campo_3":
                    const prsd_mc = parseInt(position_id.charAt(position_id.length - 1), 10) - 1;
                    updatedJogadores.mc[prsd_mc] = "000000";
                    break;
                case "ponta_esquerda":
                    updatedJogadores.p[0] = "000000";
                    break;
                case "ponta_direita":
                    updatedJogadores.p[1] = "000000";
                    break;
                case "centro_avante":
                    updatedJogadores.ca = "000000";
                    break;
                default:
                    return reply(`<:Negado:1023390188782751836> | **Posição inválida.**`);
            }
    
            await client.prisma.dreemycards_users.update({
                where: { id: interaction.user.id },
                data: { jogadores: updatedJogadores }
            });
            return reply(`<:seta_roxa:996883080264552549> | Posição resetada com sucesso.`);
        }

        const player_name = interaction.options.getString('nome_jogador', true);
        const player: any = await resolvePlayer_1(client, findUser.elenco, player_name);
            if(position_id === "goleiro" && player.pos !== "gk") return reply(`<:Negado:1023390188782751836> | **Este jogador não é um goleiro, você não pode adiciona-lo ao gol.**`);
            if((position_id === "ponta_esquerda" || position_id === "ponta_direita") && player.pos !== "p") return reply(`<:Negado:1023390188782751836> | **Este jogador não é um ponta, você não pode adiciona-lo nesta posição.**`);
            if((position_id === "zagueiro_1" || position_id === "zagueiro_2" || position_id === "zagueiro_3" || position_id === "zagueiro_4") && player.pos !== "zag") return reply(`<:Negado:1023390188782751836> | **Este jogador não é um zagueiro, você não pode adiciona-lo nesta posição.**`);
            if((position_id === "meio_campo_1" || position_id === "meio_campo_2" || position_id === "meio_campo_3") && player.pos !== "mc") return reply(`<:Negado:1023390188782751836> | **Este jogador não é um meio campo, você não pode adiciona-lo nesta posição.**`);
            if(position_id === "centro_avante" && player.pos !== "ca") return reply(`<:Negado:1023390188782751836> | **Este jogador não é um centro avante, você não pode adiciona-lo nesta posição.**`);
            
            if(position_id === "goleiro") {
                if(findUser.jogadores.gol !== ("000000")) {
                    if(findUser.jogadores.gol.id === player.id) return reply(`<:seta_roxa:996883080264552549> | Não foi possivel concluir a operação, o ${player.nome} já está no seu time.`);
                };
                findUser.jogadores.gol = player;
                await client.prisma.dreemycards_users.update({ where: {id: interaction.user.id},data: {jogadores: findUser.jogadores}});
                return reply(`<:seta_roxa:996883080264552549> | Operação concluida com sucesso, o ${player.nome} foi definido como goleiro.`);
            };

            if(position_id.includes("zagueiro")) {
                for(var i = 0; i < findUser.jogadores.zag.length; i++) {
                    if(findUser.jogadores.zag[i] !== "000000") {
                    if(findUser.jogadores.zag[i].id === player.id) return reply(`<:seta_roxa:996883080264552549> | Não foi possivel concluir a operação, o ${player.nome} já está no seu time.`);
                    };
                };
                var prsd;
                if(position_id.includes("1")) {prsd = 0};
                if(position_id.includes("2")) {prsd = 1};
                if(position_id.includes("3")) {prsd = 2};
                if(position_id.includes("4")) {prsd = 3};
                findUser.jogadores.zag[prsd] = player;
                await client.prisma.dreemycards_users.update({ where: {id: interaction.user.id},data: {jogadores: findUser.jogadores}});
                return reply(`<:seta_roxa:996883080264552549> | Operação concluida com sucesso, o ${player.nome} foi definido como zagueiro.`);
            };

            if(position_id.includes("meio_campo")) {
                for(var i = 0; i < findUser.jogadores.mc.length; i++) {
                    if(findUser.jogadores.mc[i] !== "000000") {
                    if(findUser.jogadores.mc[i].id === player.id) return reply(`<:seta_roxa:996883080264552549> | Não foi possivel concluir a operação, o ${player.nome} já está no seu time.`);
                    };
                };
                var prsd;
                if(position_id.includes("1")) {prsd = 0};
                if(position_id.includes("2")) {prsd = 1};
                if(position_id.includes("3")) {prsd = 2};
                findUser.jogadores.mc[prsd] = player;
                await client.prisma.dreemycards_users.update({ where: {id: interaction.user.id},data: {jogadores: findUser.jogadores}});
                return reply(`<:seta_roxa:996883080264552549> | Operação concluida com sucesso, o ${player.nome} foi definido como meio campo.`);
            };

            if(position_id.includes("ponta")) {
                for(var i = 0; i < findUser.jogadores.p.length; i++) {
                    if(findUser.jogadores.p[i] !== "000000") {
                    if(findUser.jogadores.p[i].id === player.id) return reply(`<:seta_roxa:996883080264552549> | Não foi possivel concluir a operação, o ${player.nome} já está no seu time.`);
                    };
                };
                var prsd;
                if(position_id.includes("esquerda")) {prsd = 0};
                if(position_id.includes("direita")) {prsd = 1};
                findUser.jogadores.p[prsd] = player;
                await client.prisma.dreemycards_users.update({ where: {id: interaction.user.id},data: {jogadores: findUser.jogadores}});
                return reply(`<:seta_roxa:996883080264552549> | Operação concluida com sucesso, o ${player.nome} foi definido como ponta.`);
            };

            if(position_id === "centro_avante") {
                if(findUser.jogadores.ca !== ("000000")) {
                    if(findUser.jogadores.ca.id === player.id) return reply(`<:seta_roxa:996883080264552549> | Não foi possivel concluir a operação, o ${player.nome} já está no seu time.`);
                };
                findUser.jogadores.ca = player;
                await client.prisma.dreemycards_users.update({ where: {id: interaction.user.id},data: {jogadores: findUser.jogadores}});
                return reply(`<:seta_roxa:996883080264552549> | Operação concluida com sucesso, o ${player.nome} foi definido como centro-avante.`);
            };
        } catch (err) {
            if(err === "not_in_elenco") return reply(`<:Negado:1023390188782751836> | **Você não possui este jogador em seu elenco.**`);
            if(err === "player_not_exists") return reply(`<:Negado:1023390188782751836> | **Este jogador não existe no banco de dados do DreemyCards.**`);
            console.error("[position] erro inesperado:", err);
            return reply(`<:Negado:1023390188782751836> | **Não foi possível concluir a operação. Tente novamente.**`);
        }
    };
};
