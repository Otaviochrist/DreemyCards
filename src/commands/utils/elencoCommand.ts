import { EmbedBuilder, ChatInputCommandInteraction } from "discord.js";
import { calculatePlayer, resolvePlayerPosition } from "../../controllers/playersManager";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { resolvePlayersInElenco, sliceArray } from "../../controllers/elencoController";
import { HELP_COLOR } from "../../controllers/helpUi";
import { version } from "../../../package.json";

export default class extends Command {
    constructor() {
        super("elenco", "Ver o elenco de jogadores do seu time.", ["SendMessages"]);
    }

    buildCommand() {
        this.builder.setDMPermission(false).addIntegerOption((option) =>
            option.setName("pagina").setDescription("Selecione a página").setRequired(true).setMinValue(1).setMaxValue(100),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const page = interaction.options.getInteger("pagina", true);
        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
        if (!findUser) {
            return interaction.reply({
                content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**`,
                ephemeral: true,
            });
        }
        const resolveElenco: any = await resolvePlayersInElenco(client, sliceArray(findUser.elenco, 8)[page - 1]);
        if (!resolveElenco || resolveElenco.length <= 0) {
            return interaction.reply({
                content: `<:Negado:1023390188782751836> | **Você não possui jogadores nesta pagina (${page})**`,
                ephemeral: true,
            });
        }
        const totalPages = Math.max(1, Math.ceil(findUser.elenco.length / 8));
        const lines = resolveElenco.map((jogador: any) => {
            const pos = resolvePlayerPosition(jogador);
            const valor = calculatePlayer(jogador, "compra").format;
            return `${jogador.nome}  ${jogador.raridade}  ${jogador.overall}\n\`ID ${jogador.id}\`  ${pos}  ${valor}`;
        });
        const embed = new EmbedBuilder()
            .setTitle(`${findUser.timeSigla} ${findUser.timeName}`)
            .setColor(HELP_COLOR)
            .setDescription(`Página ${page}/${totalPages} · ${findUser.elenco.length} cartas`)
            .addFields({ name: "Álbum", value: lines.join("\n\n") })
            .setFooter({ text: `v${version} · /shop vender` });
        return interaction.reply({ embeds: [embed] });
    }
}
