import { MINIMA } from "../../config/rp";
import { formatRpAction, rpActionEmbed } from "../../rp/actionUi";
import { matchSheet } from "../../competitions/live";
import type { StreetMatchState } from "../../rp/types";
import { competitionError, statusLabel, phaseLabel } from "../../competitions/config";
import { competitionAutocomplete } from "../../competitions/autocomplete";
import { ChatInputCommandInteraction, MessageFlags, type SlashCommandSubcommandBuilder, type AutocompleteInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { snapshot } from "../../competitions/service";
import { gamesPayload, tablePayload } from "../../competitions/ui";
import { setLineup, advanceCompetition } from "../../competitions/live";
import { keeper, penaltyOrder, takePenalty } from "../../competitions/penalties";
import { isAdminInteraction } from "../../security/authorization";

export default class extends Command {
    constructor() {
        super("campeonato", "Competições, tabela, jogos e escalação oficial.");
    }
    buildCommand() {
        const editionOption = (s: SlashCommandSubcommandBuilder) =>
            s.addStringOption((o) => o.setName("id").setDescription("Selecione a competição").setRequired(true).setAutocomplete(true));
        this.guildOnly()
            .addSubcommand((s) => s.setName("listar").setDescription("Listar competições do servidor"))
            .addSubcommand((s) => editionOption(s.setName("ver").setDescription("Abrir a classificação")))
            .addSubcommand((s) => editionOption(s.setName("jogos").setDescription("Calendário e rodadas")))
            .addSubcommand((s) =>
                s
                    .setName("jogo")
                    .setDescription("Status e escalação de um jogo")
                    .addStringOption((o) => o.setName("id").setDescription("Selecione o jogo").setRequired(true).setAutocomplete(true)),
            )
            .addSubcommand((s) =>
                s
                    .setName("escalar")
                    .setDescription("Capitão escala e confirma prontidão")
                    .addStringOption((o) => o.setName("jogo").setDescription("Selecione o jogo").setRequired(true).setAutocomplete(true))
                    .addStringOption((o) =>
                        o.setName("jogadores").setDescription("IDs dos humanos separados por vírgula, na ordem desejada").setRequired(true),
                    )
                    .addBooleanOption((o) => o.setName("confirmar").setDescription("Confirmar prontidão para iniciar").setRequired(true)),
            )
            .addSubcommand((s) => editionOption(s.setName("vagas").setDescription("Destinos e vagas conquistadas")))
            .addSubcommand((s) =>
                s
                    .setName("ordem-penaltis")
                    .setDescription("Capitão confirma ordem de cobradores")
                    .addStringOption((o) => o.setName("jogo").setDescription("Selecione o jogo").setRequired(true).setAutocomplete(true))
                    .addStringOption((o) =>
                        o.setName("jogadores").setDescription("Todos os humanos escalados, IDs separados por vírgula").setRequired(true),
                    ),
            )
            .addSubcommand((s) =>
                s
                    .setName("penalti")
                    .setDescription("Cobrar ou defender durante a disputa")
                    .addStringOption((o) => o.setName("jogo").setDescription("Selecione o jogo").setRequired(true).setAutocomplete(true))
                    .addStringOption((o) =>
                        o
                            .setName("acao")
                            .setDescription("Sua ação")
                            .setRequired(true)
                            .addChoices({ name: "Cobrar", value: "kick" }, { name: "Defender", value: "save" }),
                    ),
            );
    }
    override async handleAutocomplete(client: DreemyClient, i: AutocompleteInteraction) {
        await competitionAutocomplete(client, i, false);
    }
    async handleExecution(client: DreemyClient, i: ChatInputCommandInteraction) {
        const sub = i.options.getSubcommand();
        if (!i.deferred && !i.replied) await i.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            const guild = i.guildId!;
            if (sub === "listar") {
                const rows = await client.prisma.dreemycompetitions_editions.findMany({
                    where: { guildId: guild, ...(!isAdminInteraction(i) ? { status: { not: "draft" } } : {}) },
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
                const before = previous.state as StreetMatchState;
                const text = await takePenalty(client.prisma, guild, i.user.id, id, defend);
                const row = await client.prisma.dreemyrp_street_matches.findUniqueOrThrow({ where: { competitionFixtureId: id } });
                const after = row.state as StreetMatchState,
                    sheet = matchSheet(before, i.user.id);
                await advanceCompetition(client, row.uuid);
                if (!sheet) return i.editReply(text);
                const shootout = after.competition!.shootout!;
                const pendingKeeper = shootout.pending ? keeper(after, shootout.pending.side === "home" ? "away" : "home") : null;
                const nextSide = shootout.kicks.length % 2 === 0 ? "home" : "away";
                const nextKicker =
                    shootout.orders[nextSide][shootout.kicks.filter((k) => k.side === nextSide).length % shootout.orders[nextSide].length];
                const mention = (user: string) => (user.startsWith("npc:") ? "O NPC" : `<@${user}>`);
                const next = shootout.pending
                    ? `${mention(pendingKeeper!.discordId)} deve usar /campeonato penalti com Defender e clicar em Rolar. O resultado aguarda a oposição.`
                    : shootout.winner
                      ? "Disputa encerrada. Confira o resultado do jogo."
                      : `${mention(nextKicker)} é o próximo cobrador: use /campeonato penalti com Cobrar e clique em Rolar. NPC jogam automaticamente.`;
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
                if (data.edition.status === "draft" && !isAdminInteraction(i)) throw new Error("Rascunho exclusivo da staff.");
                const match = await client.prisma.dreemyrp_street_matches.findUnique({ where: { competitionFixtureId: id } }),
                    state = match?.state as import("../../rp/types").StreetMatchState | null,
                    lineup = f.lineup as import("../../competitions/settlement").FixtureLineup;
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
            if (data.edition.status === "draft" && !isAdminInteraction(i)) throw new Error("Rascunho exclusivo da staff.");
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
}
export function parseIds(value: string): string[] {
    const ids = value
        .split(/[,\s]+/)
        .filter(Boolean)
        .map((id) => id.replace(/[<@!>]/g, ""));
    if (ids.some((id) => !/^\d{17,20}$/.test(id))) throw new Error("Informe IDs/menções de usuários separados por vírgula.");
    return ids;
}
