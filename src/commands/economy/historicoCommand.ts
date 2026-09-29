import { EmbedBuilder, ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { displayMatchLine, listMatchesForUser, recordForUser } from "../../controllers/matchHistory";

export default class extends Command {
    constructor() {
        super("historico", "Veja as últimas partidas do seu time.", ["SendMessages"]);
    }

    buildCommand() {
        this.builder
            .setDMPermission(false)
            .addUserOption((option) =>
                option
                    .setName("usuario")
                    .setDescription("Mencione um usuário para ver o histórico.")
                    .setRequired(false),
            );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const target = interaction.options.getUser("usuario") ?? interaction.user;
        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: target.id } });
        if (!findUser) {
            return interaction.reply({
                content: `<:Negado:1023390188782751836> | **${target.id === interaction.user.id ? "Você precisa" : "Este usuário precisa"} criar um time utilizando \`/registrar\`.**`,
                ephemeral: true,
            });
        }

        const matches = await listMatchesForUser(client, target.id, 10);
        const record = recordForUser(matches, target.id);
        const list = matches.length
            ? "```\n" + matches.map((match) => displayMatchLine(match, target.id)).join("\n") + "\n```"
            : "Nenhuma partida gravada. Joga com `/match`.";
        const embed = new EmbedBuilder()
            .setAuthor({ name: findUser.timeName, iconURL: target.displayAvatarURL({ size: 128, extension: "png" }) })
            .setTitle(`${record.wins}V  ${record.draws}E  ${record.losses}D`)
            .setColor(0x6c5ce7)
            .setDescription(
                matches.length
                    ? `**${findUser.timeName}** · últimas ${matches.length}\n${list}`
                    : `**${findUser.timeName}**\n${list}`,
            )
            .setFooter({
                text: "DreemyCards",
                iconURL: client.user?.displayAvatarURL({ size: 128, extension: "png" }),
            });

        return interaction.reply({ embeds: [embed] });
    }
}
