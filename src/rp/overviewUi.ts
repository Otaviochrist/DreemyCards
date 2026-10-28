import { createHash } from "node:crypto";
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
import { isUserBlacklisted } from "../security/authorization";
import { matchMomentum, matchSummaryPage, overviewNames } from "../ui/matchMomentum";
import { characterLabel } from "./narration";
import { possession } from "./matchOverview";
import type { MatchEvent, MatchState } from "./types";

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
        pos = possession(overview),
        eventsPerPage = 8;
    const pages = Math.max(1, Math.ceil(overview.events.length / eventsPerPage));
    page = Math.max(0, Math.min(page, pages - 1));
    const shootout = state.competition?.shootout;
    const penalties = shootout
        ? `\nPênaltis: **${shootout.kicks.filter((k) => k.side === "home" && k.scored).length}–${shootout.kicks.filter((k) => k.side === "away" && k.scored).length}**`
        : "";
    const embed = new EmbedBuilder()
        .setTitle(`${names.home} ${state.humanGoals} × ${state.npcGoals} ${names.away}`.slice(0, 256))
        .setColor(0xe8c56c);
    embed.setFooter({
        text:
            (overview.partial
                ? "Registro parcial: apenas os lances acompanhados entram nas estatísticas."
                : "Dreemy Champions · Fluxo de Ataque · Pressão ofensiva relativa") + ` · ${overviewReference(kind, id)}`,
    });
    const files: AttachmentBuilder[] = [];
    if (tab === "events") {
        embed.setDescription(
            `**Eventos em ordem · ${page + 1}/${pages}**${penalties}\nGols, assistências, faltas, cartões e lesões registrados. Use os botões para continuar.`,
        );
        embed.setImage("attachment://eventos-partida.png");
        files.push(new AttachmentBuilder(await matchSummaryPage(state, page), { name: "eventos-partida.png" }));
    } else if (tab === "stats") {
        const a = overview.teams.home,
            b = overview.teams.away;
        embed.setDescription(
            `**Estatísticas · Casa × Fora**${penalties}\n\n` +
                [
                    `Distribuição de ações: **${pos ? `${pos.home}% × ${pos.away}%` : "—"}**`,
                    `Ações com a bola: **${a.actions} × ${b.actions}**`,
                    `Finalizações: **${a.shots} × ${b.shots}**`,
                    `No alvo: **${a.onTarget} × ${b.onTarget}**`,
                    `Defesas do goleiro: **${a.saves} × ${b.saves}**`,
                    `Passes certos/tentados: **${a.completedPasses}/${a.passes} × ${b.completedPasses}/${b.passes}**`,
                    `Dribles certos/tentados: **${a.wonDribbles}/${a.dribbles} × ${b.wonDribbles}/${b.dribbles}**`,
                    `Recuperações em disputa: **${a.recoveries} × ${b.recoveries}**`,
                    `Escanteios cobrados: **${a.corners} × ${b.corners}**`,
                    `Faltas cometidas: **${a.fouls} × ${b.fouls}**`,
                    `Amarelos: **${a.yellows} × ${b.yellows}**`,
                    `Vermelhos: **${a.reds} × ${b.reds}**`,
                ]
                    .map((line) => `> ${line}`)
                    .join("\n"),
        );
    } else {
        embed.setDescription(
            `**Resumo final**${penalties}\nEstatísticas, eventos e Fluxo de Ataque na imagem.\n${pages > 1 ? `Há ${pages} páginas de eventos; use **Eventos** para ver a continuação.` : "Os eventos aparecem em ordem cronológica."}\nO relógio usa tempos e turnos do RP.`,
        );
        embed.setImage("attachment://resumo-partida.png");
        files.push(new AttachmentBuilder(await matchMomentum(state), { name: "resumo-partida.png" }));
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
        if (await isUserBlacklisted(client, i.user.id)) throw new Error("Você não pode usar este painel.");
        const [kind, id, tab, page] = i.customId.slice(OVERVIEW_PREFIX.length).split(":");
        if ((kind !== "street" && kind !== "legacy") || !["summary", "events", "stats"].includes(tab)) throw new Error("Página inválida.");
        const row =
            kind === "street"
                ? await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: id } })
                : await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
        const state = row?.state as MatchState | undefined;
        if (!state || state.phase !== "ended" || !state.overview?.ready) throw new Error("Overview indisponível para esta partida.");
        const channelId = kind === "street" && row && "channelId" in row ? row.channelId : state.overviewContext?.channelId;
        const channel = channelId ? await client.channels.fetch(channelId).catch(() => null) : null;
        if (!channel || !("guildId" in channel) || channel.guildId !== i.guildId)
            throw new Error("Esta partida pertence a outro servidor.");
        await i.deferUpdate();
        await fillOverviewLabels(client, state);
        await i.editReply(await overviewPayload(state, kind, id, tab, Number(page) || 0));
    } catch (error) {
        const content = error instanceof Error ? error.message : "Não foi possível abrir o overview.";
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
