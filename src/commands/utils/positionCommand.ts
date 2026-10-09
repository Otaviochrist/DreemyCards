import { AutocompleteInteraction, ChatInputCommandInteraction, MessageFlags } from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import {
    POSITIONS,
    POSITION_NAMES,
    VAGA_VAZIA,
    autoLineup,
    emptySlotLabels,
    getSlot,
    isFilled,
    lineupHasPlayer,
    normalizeLineup,
    setSlot,
    totalSkill,
} from "../../controllers/formationController";
import { findPlayer, ownedPlayers, searchPlayers } from "../../controllers/playersManager";
import { MESSAGES, replyError, replySuccess } from "../../ui/theme";

const positionChoices = POSITIONS.map((def) => ({ name: def.label, value: def.choice }));

export default class extends Command {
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
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }, select: { elenco: true } });
        const def = POSITIONS.find((position) => position.choice === interaction.options.getString("posicao"));
        const pool = ownedPlayers(client.catalog, user?.elenco ?? []).filter((player) => !def || player.pos === def.pos);
        await interaction.respond(
            searchPlayers(pool, interaction.options.getFocused()).map((player) => ({
                name: `${player.nome} · ${player.overall} · hab. ${player.habilidade}`.slice(0, 100),
                value: player.id,
            })),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
        if (!user) return replyError(interaction, MESSAGES.notRegistered);
        const lineup = normalizeLineup(user.jogadores);
        const save = (next: typeof lineup) =>
            client.prisma.dreemycards_users.update({
                where: { id: interaction.user.id },
                data: { jogadores: next as InputJsonValue },
            });
        const subCommand = interaction.options.getSubcommand();

        if (subCommand === "auto") {
            const next = autoLineup(ownedPlayers(client.catalog, user.elenco));
            await save(next);
            const missing = emptySlotLabels(next);
            return interaction.reply({
                content: missing.length
                    ? `Time escalado (habilidade ${totalSkill(next)}). Faltam cartas para: ${missing.join(", ")}.`
                    : `Time completo escalado (habilidade ${totalSkill(next)}). Veja com \`/time\`.`,
                flags: MessageFlags.Ephemeral,
            });
        }

        const def = POSITIONS.find((position) => position.choice === interaction.options.getString("posicao", true));
        if (!def) return replyError(interaction, "Posição inválida.");

        if (subCommand === "reset") {
            await save(setSlot(lineup, def, VAGA_VAZIA));
            return replySuccess(interaction, `${def.label} liberado.`);
        }

        const player = findPlayer(client.catalog, interaction.options.getString("nome_jogador", true));
        if (!player) return replyError(interaction, "Este jogador não existe no catálogo do DreemyCards.");
        const freshUser = await client.prisma.dreemycards_users.findUnique({
            where: { id: interaction.user.id },
            select: { elenco: true },
        });
        if (!freshUser?.elenco.includes(player.id)) {
            return replyError(interaction, "Player foi removido do seu elenco ou não pertence mais ao seu time.");
        }
        if (player.pos !== def.pos) {
            return replyError(interaction, `${player.nome} é ${POSITION_NAMES[player.pos]}; não pode jogar como ${def.label}.`);
        }
        const current = getSlot(lineup, def);
        if (isFilled(current) && current.id === player.id) return replyError(interaction, `${player.nome} já está nesta posição.`);
        if (lineupHasPlayer(lineup, player.id)) return replyError(interaction, `${player.nome} já está escalado em outra posição.`);

        await save(setSlot(lineup, def, player));
        return replySuccess(interaction, `${player.nome} definido como ${def.label}.`);
    }
}
