import { EmbedBuilder, CommandInteraction, GuildMember } from 'discord.js';
import { cards2client } from '../../controllers/playersManager';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';

export default class extends Command {
    constructor() {super('reloadplayers','Recarregar os jogadores do DreemyCards.',['SendMessages', "Administrator"])};
    buildCommand() {this.builder.setDMPermission(false)};

    async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
        const resolveMemberPermissions = interaction.member as GuildMember
        if(!["981273594963300382", "1149526609624318002", "1097596522973102140"].includes(resolveMemberPermissions.guild.id)) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Este comando só pode ser usado no servidor DreemyChampionsRoleplay**`, ephemeral: true });
        if(!resolveMemberPermissions.permissions.has("Administrator")) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Você não tem permissão de usar este comando.**`, ephemeral: true });
        client.jogadores = {};
        await cards2client(client).then(() => { 
            interaction.reply({ content: `<:Aprovado:1023389837199421500> | **Os jogadores do dreemycards foram recarregados com sucesso.**`, ephemeral: true });
        }).catch((err) => {
            interaction.reply({ content: `<:Negado:1023390188782751836> | **Não foi possível recarregar os jogadores do dreemycards no momento, tente novamente mais tarde.**`, ephemeral: true });
        });
    };
};