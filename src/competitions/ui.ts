import { workflowOf } from "./workflowState";
import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    type ButtonInteraction,
} from "discord.js";
import type DreemyClient from "../client";
import { competitionTable } from "../ui/competitionTable";
import { competitionError, statusLabel } from "./config";
import { COLORS } from "../ui/theme";
import { isAdminInteraction, isUserBlacklisted } from "../security/authorization";
import { snapshot } from "./service";
import { standings } from "./standings";
export const COMPETITION_PREFIX = "competition:";
export async function tablePayload(client: DreemyClient, id: string, guildId: string, group = 0) {
    const data = await snapshot(client.prisma, id, guildId),
        e = data.edition;
    const isBracket = e.format === "knockout" || (e.format === "groups" && e.stage > 0);
    const buttons = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`${COMPETITION_PREFIX}games:${id}:0`).setLabel("Rodadas e jogos").setStyle(ButtonStyle.Secondary),
    );
    if (e.format === "groups" && !isBracket) {
        buttons.addComponents(
            new ButtonBuilder()
                .setCustomId(`${COMPETITION_PREFIX}table:${id}:${(group + 1) % data.config.groups}`)
                .setLabel(`Ver grupo ${((group + 1) % data.config.groups) + 1}`)
                .setStyle(ButtonStyle.Primary),
        );
    }
    if (isBracket) {
        const games = data.games.filter((f) => f.stage === e.stage && f.status !== "cancelled"),
            names = new Map(data.teams.map((t) => [t.uuid, t.name]));
        return {
            embeds: [
                new EmbedBuilder()
                    .setTitle(`${e.name} · Mata-mata · Fase ${e.stage + 1}`)
                    .setColor(COLORS.brand)
                    .setDescription(
                        games
                            .map((f) =>
                                f.homeId === f.awayId
                                    ? `**${names.get(f.homeId)}** avança sem jogar.`
                                    : `${names.get(f.homeId)} **${f.homeGoals ?? "–"} × ${f.awayGoals ?? "–"}** ${names.get(f.awayId)} · ${f.leg === 2 ? "volta" : "ida/jogo único"}\n${f.homePenalties !== null ? `Pênaltis: ${f.homePenalties}–${f.awayPenalties}. ` : ""}${f.winnerId ? `Classificado: ${names.get(f.winnerId)}.` : statusLabel(f.status)}`,
                            )
                            .join("\n\n")
                            .slice(0, 4000) || "Aguardando confrontos.",
                    ),
            ],
            components: [buttons],
            files: [],
            attachments: [],
        };
    }
    const teams = data.teams.filter((t) => t.entryStage === 0 && (e.format !== "groups" || t.group === group)),
        games = data.games.filter((f) => f.stage === 0 && (e.format !== "groups" || f.group === group));
    const rows = standings(teams, games, data.config),
        round = Math.max(
            workflowOf(e.workflow).activeRound,
            1,
            ...games.filter((f) => ["done", "wo", "live"].includes(f.status)).map((f) => f.round),
        );
    const image = await competitionTable({
        title: `TABELA ${e.name}`,
        subtitle: `${e.season}${e.format === "groups" ? ` · GRUPO ${group + 1}` : ""}`,
        round: `RODADA ${round}`,
        rows,
        zones: data.config.zones,
    });
    return {
        embeds: [
            new EmbedBuilder()
                .setTitle(`${e.name}${e.format === "groups" ? ` · Grupo ${group + 1}` : ""}`)
                .setColor(0x055d38)
                .setDescription(
                    `${e.status === "draft" ? "Prévia — ainda não publicada." : e.status === "closed" ? "Competição encerrada." : "Classificação provisória."}${rows.some((r) => r.unresolved) ? "\nHá igualdade nos critérios; ordem provisória até decisão da staff." : ""}`,
                )
                .setImage("attachment://classificacao.png"),
        ],
        files: [new AttachmentBuilder(image, { name: "classificacao.png" })],
        attachments: [],
        components: [buttons],
    };
}
export async function gamesPayload(client: DreemyClient, id: string, guildId: string, page = 0) {
    const data = await snapshot(client.prisma, id, guildId),
        names = new Map(data.teams.map((t) => [t.uuid, t.name])),
        games = data.games.filter((f) => f.status !== "cancelled"),
        limit = 8,
        pages = Math.max(1, Math.ceil(games.length / limit));
    page = Math.max(0, Math.min(page, pages - 1));
    const lines = games
        .slice(page * limit, (page + 1) * limit)
        .map((f) =>
            f.homeId === f.awayId
                ? `**Fase ${f.stage + 1}**\n${names.get(f.homeId)} avança sem jogar.`
                : `**Fase ${f.stage + 1} · Rodada ${f.round}${data.edition.format === "groups" && f.stage === 0 ? ` · Grupo ${f.group + 1}` : ""}**\n${names.get(f.homeId)} ${f.homeGoals ?? "–"} × ${f.awayGoals ?? "–"} ${names.get(f.awayId)} · ${statusLabel(f.status)}\nID: \`${f.uuid}\`${f.scheduledAt ? ` · <t:${Math.floor(f.scheduledAt.getTime() / 1000)}:f>` : ""}`,
        );
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${COMPETITION_PREFIX}games:${id}:${Math.max(0, page - 1)}`)
            .setLabel("Anterior")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === 0),
        new ButtonBuilder()
            .setCustomId(`${COMPETITION_PREFIX}games:${id}:${Math.min(pages - 1, page + 1)}`)
            .setLabel("Próxima")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page === pages - 1),
        new ButtonBuilder().setCustomId(`${COMPETITION_PREFIX}table:${id}:0`).setLabel("Classificação").setStyle(ButtonStyle.Primary),
    );
    return {
        embeds: [
            new EmbedBuilder()
                .setTitle(`${data.edition.name} · Jogos ${page + 1}/${pages}`)
                .setColor(COLORS.brand)
                .setDescription(lines.join("\n\n").slice(0, 4000) || "Confrontos ainda não gerados. A staff precisa abrir a prévia."),
        ],
        components: [row],
    };
}
export async function handleCompetitionButton(client: DreemyClient, interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith(COMPETITION_PREFIX)) return false;
    if (!interaction.guildId || (await isUserBlacklisted(client, interaction.user.id))) {
        await interaction.reply({ content: "Acesso indisponível.", flags: MessageFlags.Ephemeral });
        return true;
    }
    const [, action, id, pageRaw] = interaction.customId.split(":"),
        page = Number(pageRaw) || 0;
    const privateAdminView = isAdminInteraction(interaction) && interaction.message.flags.has(MessageFlags.Ephemeral);
    if (privateAdminView) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    else await interaction.deferReply();
    try {
        const data = await snapshot(client.prisma, id, interaction.guildId);
        if (data.edition.status === "draft" && !privateAdminView) throw new Error("Rascunho exclusivo da staff.");
        await interaction.editReply(
            action === "games"
                ? await gamesPayload(client, id, interaction.guildId, page)
                : await tablePayload(client, id, interaction.guildId, page),
        );
    } catch (error) {
        await interaction.editReply({ content: competitionError(error) });
    }
    return true;
}
