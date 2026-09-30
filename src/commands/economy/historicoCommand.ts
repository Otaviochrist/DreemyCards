import { ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { displayMatchLine, listMatchesForUser, recordForUser } from "../../controllers/matchHistory";
import { COLORS, MESSAGES, brandFooter, replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("historico", "Veja as últimas partidas do seu time.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly().addUserOption((option) =>
            option.setName("usuario").setDescription("Mencione um usuário para ver o histórico dele.").setRequired(false),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const target = interaction.options.getUser("usuario") ?? interaction.user;
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: target.id }, select: { timeName: true } });
        if (!user) {
            return replyError(interaction, target.id === interaction.user.id ? MESSAGES.notRegistered : MESSAGES.targetNotRegistered);
        }

        const matches = await listMatchesForUser(client, target.id, 10);
        const record = recordForUser(matches, target.id);
        const list = matches.length
            ? `**${user.timeName}** · últimas ${matches.length}\n\`\`\`\n${matches.map((match) => displayMatchLine(match, target.id)).join("\n")}\n\`\`\``
            : `**${user.timeName}**\nNenhuma partida gravada. Jogue com \`/match\`.`;
        const embed = new EmbedBuilder()
            .setAuthor({ name: user.timeName, iconURL: target.displayAvatarURL({ size: 128, extension: "png" }) })
            .setTitle(`${record.wins}V  ${record.draws}E  ${record.losses}D`)
            .setColor(COLORS.neutral)
            .setDescription(list)
            .setFooter(brandFooter(client, "Histórico"));
        return interaction.reply({ embeds: [embed] });
    }
}
