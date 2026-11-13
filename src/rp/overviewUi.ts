import { createHash } from "node:crypto";
import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    escapeMarkdown,
    MessageFlags,
    type ButtonInteraction,
} from "discord.js";
import type DreemyClient from "../client";
import { isUserBlacklisted } from "../security/authorization";
import { matchMomentum, matchDetailPage, overviewNames, overviewPage, summaryPages, OVERVIEW_EVENTS_PER_PAGE } from "../ui/matchMomentum";
import { characterLabel } from "./narration";
import {
    overviewStatistics,
    overviewActionDistribution,
    overviewEventDetails,
    overviewScore,
    formatCount,
} from "../ui/overviewPresentation";
import { OVERVIEW_THEME } from "../ui/overviewTheme";
import type { MatchEvent, MatchState } from "./types";
import { readMatchState } from "./stateJson";
import { userErrorText } from "../functions/userError";

export function overviewReference(kind: OverviewKind, id: string): string {
    return `Ref. ${createHash("sha256").update(`resumo:${kind}:${id}:v2`).digest("hex").slice(0, 12).toUpperCase()}`;
}

export const OVERVIEW_PREFIX = "rp:overview:";
export type OverviewKind = "street" | "legacy";
export function overviewEvent(event: MatchEvent): string {
    const period = event.half <= 2 ? `${event.half}º tempo` : `${event.half - 2}º da prorrogação`;
    const when =
        event.kind === "injury"
            ? "Pós-jogo"
            : event.kind.startsWith("penalty")
              ? `Disputa de pênaltis · cobrança ${event.turn}`
              : `${period} · turno ${event.turn}`;
    const name = characterLabel(event.actorId);
    const description =
        event.kind === "goal"
            ? `Gol de ${name}. ${event.assistId ? `Assistência de ${characterLabel(event.assistId)}.` : "Sem assistência."}`
            : event.kind === "yellow"
              ? `${event.secondYellow ? "Segundo amarelo" : "Amarelo"} para ${name}.`
              : event.kind === "red"
                ? `${event.secondYellow ? "Expulsão por segundo amarelo" : "Vermelho direto"}: ${name}.`
                : event.kind === "injury"
                  ? `Lesão de ${name}: afastamento de ${event.injuryGames} jogo(s).`
                  : event.kind === "foul"
                    ? `Falta cometida por ${name}.`
                    : `${event.kind === "penaltyGoal" ? "Converteu" : "Não converteu"} na disputa de pênaltis: ${name}.`;
    return `> *${when} — ${description}*`;
}
export async function overviewPayload(state: MatchState, kind: OverviewKind, id: string, tab = "summary", page = 0) {
    const overview = state.overview;
    if (!overview) throw new Error("Esta partida não possui estatísticas registradas.");
    const names = overviewNames(state),
        pos = overviewActionDistribution(state),
        eventsPerPage = OVERVIEW_EVENTS_PER_PAGE;
    const pages = summaryPages(state);
    page = overviewPage(state, page);
    const shootout = state.competition?.shootout;
    const penalties = shootout
        ? `\nPênaltis: **${shootout.kicks.filter((k) => k.side === "home" && k.scored).length}–${shootout.kicks.filter((k) => k.side === "away" && k.scored).length}**`
        : "";
    const embed = new EmbedBuilder()
        .setTitle(`${names.home} ${state.humanGoals} × ${state.npcGoals} ${names.away}`.slice(0, 256))
        .setColor(parseInt(OVERVIEW_THEME.brand.slice(1), 16));
    embed.setFooter({
        text:
            (overview.partial
                ? "Registro parcial: apenas os lances acompanhados entram nas estatísticas."
                : "Dreemy Champions · Fluxo de Ataque · Pressão ofensiva relativa") + ` · ${overviewReference(kind, id)}`,
    });
    const files: AttachmentBuilder[] = [];
    if (tab === "events") {
        const visible = overview.events.slice(page * eventsPerPage, (page + 1) * eventsPerPage);
        const eventText = visible
            .map((event) => {
                const detail = overviewEventDetails(state, event);
                return `**${escapeMarkdown(detail.title)} · ${escapeMarkdown(detail.team)}**\n${escapeMarkdown(detail.when)} · ${escapeMarkdown(detail.actor)}${detail.detail ? `\n${escapeMarkdown(detail.detail)}` : ""}`;
            })
            .join("\n\n");
        embed.setDescription(
            `**Eventos em ordem · ${page + 1}/${pages}**${penalties}\n\n${eventText || "Nenhum evento registrado."}`.slice(0, 4096),
        );
        embed.setImage("attachment://eventos-partida.png");
        files.push(
            new AttachmentBuilder(await matchDetailPage(state, "events", page), { name: "eventos-partida.png" }).setDescription(
                `Eventos da partida ${names.home} × ${names.away}, página ${page + 1}/${pages}. A lista textual está na mensagem.`.slice(
                    0,
                    1024,
                ),
            ),
        );
    } else if (tab === "stats") {
        const data = overviewStatistics(state);
        const statText = data
            .map((row) => {
                const value = (item: typeof row.home) => `${item.primary}${item.secondary ? ` (${item.secondary})` : ""}`;
                return `> ${row.label}: **${value(row.home)} × ${value(row.away)}**`;
            })
            .join("\n");
        embed.setDescription(
            `**Estatísticas · Casa × Fora**${penalties}\n\n> Distribuição de ações: **${pos ? `${pos.home}% × ${pos.away}%` : "—"}**\n> Ações registradas: **${formatCount(overview.teams?.home?.actions)} × ${formatCount(overview.teams?.away?.actions)}**\n${statText}`,
        );
        embed.setImage("attachment://estatisticas-partida.png");
        files.push(
            new AttachmentBuilder(await matchDetailPage(state, "stats"), { name: "estatisticas-partida.png" }).setDescription(
                `Comparação de estatísticas de ${names.home} e ${names.away}. Dados também disponíveis em texto na mensagem.`.slice(
                    0,
                    1024,
                ),
            ),
        );
    } else {
        embed.setDescription(
            `**Resumo final**${penalties}\nEstatísticas, eventos e Fluxo de Ataque na imagem. No celular, use as abas para leitura ampliada.\n${pages > 1 ? `Há ${pages} páginas de eventos; use **Eventos** para ver a continuação.` : "Os eventos aparecem em ordem cronológica."}\nO relógio usa tempos e turnos do RP.`,
        );
        embed.setImage("attachment://resumo-partida.png");
        const score = overviewScore(state);
        files.push(
            new AttachmentBuilder(await matchMomentum(state), { name: "resumo-partida.png" }).setDescription(
                `Resumo: ${names.home} ${score.home} × ${score.away} ${names.away}${score.penalties ? `; pênaltis ${score.penalties}` : ""}. Estatísticas e eventos podem ser consultados nas abas em texto. ${overview.partial ? "Registro parcial." : ""}`.slice(
                    0,
                    1024,
                ),
            ),
        );
    }
    const button = (label: string, nextTab: string, index = 0) =>
        new ButtonBuilder()
            .setCustomId(`${OVERVIEW_PREFIX}${kind}:${id}:${nextTab}:${index}`)
            .setLabel(label)
            .setStyle(tab === nextTab ? ButtonStyle.Primary : ButtonStyle.Secondary);
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        button("Resumo", "summary"),
        button("Eventos", "events"),
        button("Estatísticas", "stats"),
    );
    if (tab === "events")
        row.addComponents(
            button("Anterior", "events", page - 1).setDisabled(page === 0),
            button("Próxima", "events", page + 1).setDisabled(page === pages - 1),
        );
    return { content: "", embeds: [embed], files, attachments: [], components: [row], allowedMentions: { parse: [] as never[] } };
}
export async function handleOverview(client: DreemyClient, i: ButtonInteraction): Promise<void> {
    try {
        // Confirma antes de qualquer consulta: banco e Discord podem passar dos 3 s (A-05).
        await i.deferUpdate();
        if (await isUserBlacklisted(client, i.user.id)) throw new Error("Você não pode usar este painel.");
        const [kind, id, tab, page] = i.customId.slice(OVERVIEW_PREFIX.length).split(":");
        if ((kind !== "street" && kind !== "legacy") || !["summary", "events", "stats"].includes(tab)) throw new Error("Página inválida.");
        const row =
            kind === "street"
                ? await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: id } })
                : await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
        const state = readMatchState(row?.state);
        if (!state || state.phase !== "ended" || !state.overview?.ready) throw new Error("Overview indisponível para esta partida.");
        const channelId = kind === "street" && row && "channelId" in row ? row.channelId : state.overviewContext?.channelId;
        const channel = channelId ? await client.channels.fetch(channelId).catch(() => null) : null;
        if (!channel || !("guildId" in channel) || channel.guildId !== i.guildId)
            throw new Error("Esta partida pertence a outro servidor.");
        await fillOverviewLabels(client, state);
        await i.editReply(await overviewPayload(state, kind, id, tab, Number(page) || 0));
    } catch (error) {
        const content = userErrorText(error, "overview", "Não foi possível abrir o overview.");
        if (i.deferred || i.replied) await i.followUp({ content, flags: MessageFlags.Ephemeral });
        else await i.reply({ content, flags: MessageFlags.Ephemeral });
    }
}

/** Snapshot readable human names; never invent player names or jersey numbers. */
export async function fillOverviewLabels(client: DreemyClient, state: MatchState): Promise<void> {
    if (!state.overview) return;
    const labels = { ...state.overview.labels };
    const ids = [
        ...new Set(state.overview.events.flatMap((event) => [event.actorId, event.assistId].filter((id): id is string => Boolean(id)))),
    ];
    for (const id of ids) {
        if (labels[id] || !/^\d{10,20}$/.test(id)) continue;
        const user = client.users?.cache.get(id) ?? (await client.users?.fetch(id).catch(() => null));
        if (user) labels[id] = user.displayName.replace(/[\r\n]/g, " ").slice(0, 80);
    }
    state.overview.labels = labels;
}
