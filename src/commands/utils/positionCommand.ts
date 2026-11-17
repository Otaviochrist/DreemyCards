import { AutocompleteInteraction, ChatInputCommandInteraction, MessageFlags } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { POSITIONS, emptySlotLabels, totalSkill } from "../../controllers/formationController";
import { changeLineup, lineupSuggestions, type LineupChange } from "../../services/lineupService";
import { replyError, replySuccess } from "../../ui/theme";

const positionChoices = POSITIONS.map((def) => ({ name: def.label, value: def.choice }));

export default class extends Command {
    override readonly ack = { ephemeral: true } as const;

    constructor() {
        super("position", "Altere as posições do seu time.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly()
            .addSubcommand((sub) =>
                sub
                    .setName("set")
                    .setDescription("Escale um jogador numa posição")
                    .addStringOption((option) =>
                        option
                            .setName("posicao")
                            .setDescription("Posição")
                            .setRequired(true)
                            .addChoices(...positionChoices),
                    )
                    .addStringOption((option) =>
                        option
                            .setName("nome_jogador")
                            .setDescription("Jogador do seu elenco (nome ou ID)")
                            .setRequired(true)
                            .setAutocomplete(true),
                    ),
            )
            .addSubcommand((sub) =>
                sub
                    .setName("reset")
                    .setDescription("Limpe uma posição do time")
                    .addStringOption((option) =>
                        option
                            .setName("posicao")
                            .setDescription("Posição a limpar")
                            .setRequired(true)
                            .addChoices(...positionChoices),
                    ),
            )
            .addSubcommand((sub) => sub.setName("auto").setDescription("Escale automaticamente os melhores jogadores do seu elenco"));
    }

    override async handleAutocomplete(client: DreemyClient, interaction: AutocompleteInteraction) {
        const players = await lineupSuggestions(
            client.prisma,
            client.catalog,
            interaction.user.id,
            interaction.options.getString("posicao"),
            interaction.options.getFocused(),
        );
        await interaction.respond(
            players.map((player) => ({
                name: `${player.nome} · ${player.overall} · hab. ${player.habilidade}`.slice(0, 100),
                value: player.id,
            })),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        if (!interaction.deferred && !interaction.replied) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const subCommand = interaction.options.getSubcommand();
        let change: LineupChange;
        if (subCommand === "auto") change = { mode: "auto" };
        else if (subCommand === "reset") change = { mode: "reset", position: interaction.options.getString("posicao", true) };
        else if (subCommand === "set") {
            change = {
                mode: "set",
                position: interaction.options.getString("posicao", true),
                player: interaction.options.getString("nome_jogador", true),
            };
        } else return replyError(interaction, "Ação inválida.");
        const result = await changeLineup(client.prisma, client.catalog, interaction.user.id, change);
        if (!result.ok) return replyError(interaction, result.error);
        if (result.mode === "auto") {
            const missing = emptySlotLabels(result.lineup);
            return interaction.editReply({
                content: missing.length
                    ? `Time escalado (habilidade ${totalSkill(result.lineup)}). Faltam cartas para: ${missing.join(", ")}.`
                    : `Time completo escalado (habilidade ${totalSkill(result.lineup)}). Veja com \`/time\`.`,
            });
        }
        if (result.mode === "reset") return replySuccess(interaction, `${result.position.label} liberado.`);
        return replySuccess(interaction, `${result.player.nome} definido como ${result.position.label}.`);
    }
}
