import { ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { COLORS, MESSAGES, brandFooter, formatMoney, replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("money", "Veja quantos euros você possui.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly().addUserOption((option) =>
            option.setName("usuario").setDescription("Mencione um usuário para ver o saldo dele.").setRequired(false),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const target = interaction.options.getUser("usuario") ?? interaction.user;
        const isSelf = target.id === interaction.user.id;
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: target.id }, select: { money: true } });
        if (!user) return replyError(interaction, isSelf ? MESSAGES.notRegistered : MESSAGES.targetNotRegistered);

        const embed = new EmbedBuilder()
            .setAuthor({ name: isSelf ? "Seu saldo" : `Saldo de ${target.username}`, iconURL: target.displayAvatarURL({ size: 128 }) })
            .setTitle(formatMoney(user.money))
            .setColor(COLORS.success)
            .setDescription(isSelf ? "Ganhe mais vendendo cartas repetidas, no `/obter` e nos packs diários." : null)
            .setFooter(brandFooter(client, "Economia"));
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
}
