import { ChatInputCommandInteraction, EmbedBuilder } from 'discord.js';
import DreemyClient from '../../client';
import Command from '../../controllers/commandStructure';

export default class extends Command {
    constructor() {super('money','Veja a quantidade de euros que você possui.',['SendMessages'])};
    buildCommand() {
        this.builder
            .setDMPermission(false)
            .addUserOption((option) => option
            .setName("usuario").setDescription("Mencione um usuário para ver o dinheiro.").setRequired(false))
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const user = interaction.options.getUser('usuario');
        if(user) {
            const fuser = await client.prisma.dreemycards_users.findUnique({ where: { id: user.id }});
            if(!fuser) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Este usuário não possui um time cadastrado.**`, ephemeral: true });
            const balanceEmbed = new EmbedBuilder()
                .setTitle(`💰 Saldo de ${user.username}`)
                .setColor("#2ECC71")
                .setDescription(`O saldo disponível é:\n\n**${fuser.money.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR'})}**`)
                .setFooter({ text: "DreemyCards • Economia" });
            return interaction.reply({ embeds: [balanceEmbed], ephemeral: true })
        };

        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }});
        if(!findUser) return interaction.reply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**`, ephemeral: true });
        const balanceEmbed = new EmbedBuilder()
            .setTitle("💰 Seu saldo")
            .setColor("#2ECC71")
            .setDescription(`Você tem **${findUser.money.toLocaleString("pt-BR", { style: 'currency', currency: 'EUR'})}** disponível.`)
            .setFooter({ text: "DreemyCards • Economia" });
        return interaction.reply({ embeds: [balanceEmbed], ephemeral: true })
    }
}