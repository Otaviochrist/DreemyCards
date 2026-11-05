import { MINIMA } from "../../config/rp";
import { formatRpAction, rpActionEmbed } from "../../rp/actionUi";
import { COMPETITION_TABLE_COLOR } from "../../controllers/competitionHelpUi";
import { matchSheet } from "../../competitions/live";
import { streetStateOf } from "../../rp/streetMatch";
import { readLineup } from "../../competitions/json";
import { competitionError, statusLabel, phaseLabel } from "../../competitions/config";
import type { InteractionEditReplyOptions } from "discord.js";
import DreemyClient from "../../client";
import { snapshot } from "../../competitions/service";
import { gamesPayload, tablePayload } from "../../competitions/ui";
import { setLineup, advanceCompetition } from "../../competitions/live";
import { keeper, penaltyOrder, takePenalty } from "../../competitions/penalties";

/** Shared player actions for the interactive panel; deliberately no slash-command export. */
export type CompetitionPlayerInteraction = {
    user: { id: string };
    guildId: string | null;
    deferred?: boolean;
    replied?: boolean;
    deferReply(): Promise<unknown>;
    editReply(payload: string | InteractionEditReplyOptions): Promise<unknown>;
    options: {
        getSubcommand(): string;
        getString(name: string, required: true): string;
        getString(name: string, required?: boolean): string | null;
        getBoolean(name: string, required: true): boolean;
        getBoolean(name: string, required?: boolean): boolean | null;
    };
};
export async function executeCompetitionPlayer(client: DreemyClient, i: CompetitionPlayerInteraction) {
    const sub = i.options.getSubcommand();
    if (!i.deferred && !i.replied) await i.deferReply();
    try {
        const guild = i.guildId!;
        if (sub === "listar") {
            const rows = await client.prisma.dreemycompetitions_editions.findMany({
                where: { guildId: guild, status: { not: "draft" } },
                orderBy: { createdAt: "desc" },
                take: 20,
            });
            return i.editReply(
                rows
                    .map((e) => `**${e.name} · ${e.season}** · ${statusLabel(e.status)}\n\`${e.uuid}\``)
                    .join("\n\n")
                    .slice(0, 1900) || "Nenhuma competição cadastrada.",
            );
        }
        if (sub === "escalar")
            return i.editReply(
                await setLineup(
                    client.prisma,
                    guild,
                    i.user.id,
                    i.options.getString("jogo", true),
                    parseIds(i.options.getString("jogadores", true)),
                    i.options.getBoolean("confirmar", true),
                ),
            );
        if (sub === "ordem-penaltis")
            return i.editReply(
                await penaltyOrder(
                    client.prisma,
                    guild,
                    i.user.id,
                    i.options.getString("jogo", true),
                    parseIds(i.options.getString("jogadores", true)),
                ),
            );
        if (sub === "penalti") {
            const id = i.options.getString("jogo", true),
                defend = i.options.getString("acao", true) === "save";
            const previous = await client.prisma.dreemyrp_street_matches.findUniqueOrThrow({ where: { competitionFixtureId: id } });
            const before = streetStateOf(previous);
            const text = await takePenalty(client.prisma, guild, i.user.id, id, defend);
            const row = await client.prisma.dreemyrp_street_matches.findUniqueOrThrow({ where: { competitionFixtureId: id } });
            const after = streetStateOf(row),
                sheet = before ? matchSheet(before, i.user.id) : null;
            await advanceCompetition(client, row.uuid);
            const shootout = after?.competition?.shootout;
            if (!sheet || !before || !after || !shootout) return i.editReply(text);
            const pendingKeeper = shootout.pending ? keeper(after, shootout.pending.side === "home" ? "away" : "home") : null;
            const nextSide = shootout.kicks.length % 2 === 0 ? "home" : "away";
            const nextKicker =
                shootout.orders[nextSide][shootout.kicks.filter((k) => k.side === nextSide).length % shootout.orders[nextSide].length];
            const mention = (user: string) => (user.startsWith("npc:") ? "O NPC" : `<@${user}>`);
            const next = shootout.pending
                ? `${mention(pendingKeeper!.discordId)} deve escolher Defender pênalti no painel e clicar em Rolar. O resultado aguarda a oposição.`
                : shootout.winner
                  ? "Disputa encerrada. Confira o resultado do jogo."
                  : `${mention(nextKicker)} é o próximo cobrador: escolha Cobrar pênalti no painel e clique em Rolar. NPC jogam automaticamente.`;
            const lastKick = shootout.kicks.at(-1);
            const resultText =
                shootout.pending || !lastKick
                    ? ""
                    : `${text} ${lastKick.scored ? "Gol" : lastKick.shot < MINIMA.penalti ? "Cobrança para fora" : "Defesa"}: finalização ${lastKick.shot} × defesa ${lastKick.save}.`;

            const actualRoll = defend ? shootout.kicks.at(-1)?.save : (shootout.pending?.shot ?? shootout.kicks.at(-1)?.shot);
            return i.editReply({
                content: "",
                embeds: [
                    rpActionEmbed(
                        formatRpAction({ kind: "shootout", defend }, sheet, before, after, resultText, {
                            rolled: actualRoll,
                            next,
                        }),
                        COMPETITION_TABLE_COLOR,
                    ),
                ],
                components: [],
                allowedMentions: { parse: [] },
            });
        }
        const id = i.options.getString("id", true);
        if (sub === "jogo") {
            const f = await client.prisma.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: id } }),
                data = await snapshot(client.prisma, f.editionId, guild);
            if (data.edition.status === "draft") throw new Error("Rascunho exclusivo da staff.");
            const match = await client.prisma.dreemyrp_street_matches.findUnique({ where: { competitionFixtureId: id } }),
                state = match ? streetStateOf(match) : null,
                lineup = readLineup(f.lineup, `fixture:${f.uuid}`);
            const shootout = state?.competition?.shootout,
                side = shootout ? (shootout.kicks.length % 2 === 0 ? "home" : "away") : null,
                next =
                    shootout && side
                        ? shootout.orders[side][shootout.kicks.filter((k) => k.side === side).length % shootout.orders[side].length]
                        : null;
            return i.editReply(
                `**${data.teams.find((t) => t.uuid === f.homeId)?.name} × ${data.teams.find((t) => t.uuid === f.awayId)?.name}**\nStatus: ${statusLabel(f.status)}${state ? ` · ${phaseLabel(state.phase)} · ${state.humanGoals}–${state.npcGoals}` : ""}\nCasa: ${lineup.home?.players.map((id) => `<@${id}>`).join(", ") || "NPC/não escalado"}\nFora: ${lineup.away?.players.map((id) => `<@${id}>`).join(", ") || "NPC/não escalado"}${shootout ? `\nPênaltis: ${shootout.kicks.filter((k) => k.side === "home" && k.scored).length}–${shootout.kicks.filter((k) => k.side === "away" && k.scored).length}\nOrdens: casa ${shootout.ready.home ? "pronta" : "pendente"}, fora ${shootout.ready.away ? "pronta" : "pendente"}. ${shootout.pending ? "Aguardando goleiro." : `Próximo: ${next || "–"}`}` : ""}`,
            );
        }
        const data = await snapshot(client.prisma, id, guild);
        if (data.edition.status === "draft") throw new Error("Rascunho exclusivo da staff.");
        if (sub === "ver") return i.editReply(await tablePayload(client, id, guild));
        if (sub === "jogos") return i.editReply(await gamesPayload(client, id, guild));
        const rights = await client.prisma.dreemycompetitions_entitlements.findMany({ where: { editionId: id }, take: 20 });
        return i.editReply(
            rights
                .map(
                    (r) =>
                        `\`${r.uuid}\` · ${data.teams.find((t) => t.uuid === r.participantId)?.name} → ${(r.destination as { name: string }).name} · ${statusLabel(r.status)}`,
                )
                .join("\n")
                .slice(0, 1900) || "Nenhuma vaga aplicada. Destinos só são confirmados no encerramento.",
        );
    } catch (error) {
        return i.editReply({
            content: competitionError(error),
            embeds: [],
            components: [],
        });
    }
}

export function parseIds(value: string): string[] {
    const ids = value
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((id) => id.replace(/[<@!>]/g, ""));
    if (ids.some((id) => !/^\d{17,20}$/.test(id))) throw new Error("Informe IDs/menções de usuários separados por vírgula.");
    return ids;
}
