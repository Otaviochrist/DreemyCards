import { competitionPlayerRankings, orderedPlayers } from "./playerRankings";
import { workflowOf } from "./workflowState";
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    StringSelectMenuBuilder,
    UserSelectMenuBuilder,
    AttachmentBuilder,
    type ButtonInteraction,
    type ChatInputCommandInteraction,
    type InteractionEditReplyOptions,
    type StringSelectMenuInteraction,
    type UserSelectMenuInteraction,
} from "discord.js";
import { randomUUID } from "node:crypto";
import type DreemyClient from "../client";
import {
    competitionHelpBanner,
    COMPETITION_PANEL_COLOR,
    COMPETITION_PANEL_IMAGE,
    COMPETITION_TABLE_COLOR,
} from "../controllers/competitionHelpUi";
import { executeCompetitionPlayer } from "../commands/rp/campeonatoCommand";
import { isUserBlacklisted } from "../security/authorization";
import { announceCompetitionPenaltyRoll } from "../rp/rollFlow";
import { activeHumans } from "../rp/streetRoster";
import { readStreetState } from "../rp/stateJson";
import type { StreetMatchState } from "../rp/types";
import { competitionError, isPreseason, statusLabel } from "./config";
import { snapshot } from "./service";
import { tablePayload } from "./ui";
import { preseasonPoster, ROUND_POSTER_FILE, roundPoster } from "../ui/roundPoster";

export const PLAYER_PANEL_PREFIX = "competicao:hub:";
const LEGACY_PREFIX = "competicao:help:";
const TTL = 10 * 60_000;
const PAGE_SIZE = 10;
export const PLAYER_ACTIONS = {
    listar: { label: "Competições", emoji: "🏆", help: "Escolha uma edição publicada para acompanhar." },
    ver: { label: "Classificação", emoji: "📊", help: "Escolha a competição para abrir a tabela aqui no painel." },
    artilharia: { label: "Artilharia", emoji: "⚽", help: "Gols de jogadores humanos nesta edição; disputa de pênaltis não conta." },
    assistencias: { label: "Assistências", emoji: "🎯", help: "Assistências de jogadores humanos nesta edição, sem NPCs no ranking." },
    jogos: { label: "Calendário e rodadas", emoji: "📅", help: "Escolha a competição e depois a partida que deseja consultar." },
    jogo: { label: "Detalhes da partida", emoji: "⚽", help: "Consulte placar, andamento e escalação de uma partida." },
    escalar: { label: "Escalação", emoji: "👕", help: "O capitão escolhe os jogadores e confirma a prontidão pelos botões." },
    vagas: { label: "Vagas e destinos", emoji: "🎟️", help: "Confira as vagas conquistadas pelos clubes da edição." },
    "ordem-penaltis": { label: "Ordem dos pênaltis", emoji: "📋", help: "O capitão escolhe os cobradores, um por vez, na ordem desejada." },
    penalti: {
        label: "Disputa de pênaltis",
        emoji: "🥅",
        help: "Escolha a partida e use Cobrar ou Defender; a rolagem continua pelo botão Rolar.",
    },
} as const;
type Action = keyof typeof PLAYER_ACTIONS;
type Stage = "editions" | "fixtures" | "table" | "match" | "rights" | "lineup" | "order" | "penalties" | "rankings";
type Session = {
    token: string;
    actorId: string;
    guildId: string;
    expires: number;
    busy: boolean;
    action: Action;
    stage: Stage;
    editionId?: string;
    fixtureId?: string;
    page: number;
    group: number;
    players: string[];
    notice?: string;
    leagueOnly?: boolean;
    preseason?: boolean;
    posterPage?: number;
    posterResults?: boolean;
    requestedRound?: number;
};
const VISIBLE_ACTIONS = new Set<string>(["ver", "artilharia", "assistencias", "jogos"]);
const SHOOTOUT_ACTIONS: readonly string[] = ["ordem-penaltis", "penalti"];
type Component = ButtonInteraction | StringSelectMenuInteraction | UserSelectMenuInteraction;
type PanelPayload = Pick<InteractionEditReplyOptions, "attachments" | "embeds" | "files" | "components" | "allowedMentions"> & {
    content: string;
};
type Row = ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder> | ActionRowBuilder<UserSelectMenuBuilder>;
const sessions = new Map<string, Session>();
function create(actorId: string, guildId: string): Session {
    for (const [key, value] of sessions) if (value.expires <= Date.now()) sessions.delete(key);
    while (sessions.size >= 500) sessions.delete(sessions.keys().next().value!);
    const s: Session = {
        token: randomUUID(),
        actorId,
        guildId,
        expires: Date.now() + TTL,
        busy: false,
        action: "listar",
        stage: "editions",
        page: 0,
        group: 0,
        players: [],
    };
    sessions.set(s.token, s);
    return s;
}
function button(s: Session, op: string, label: string, style = ButtonStyle.Secondary) {
    return new ButtonBuilder().setCustomId(`${PLAYER_PANEL_PREFIX}${op}:${s.token}`).setLabel(label.slice(0, 80)).setStyle(style);
}
function menu(s: Session) {
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(`${PLAYER_PANEL_PREFIX}action:${s.token}`)
            .setPlaceholder("Escolha uma ação da competição")
            .addOptions(
                Object.entries(PLAYER_ACTIONS)
                    .filter(([value]) => VISIBLE_ACTIONS.has(value))
                    .map(([value, item]) => ({
                        value,
                        label: item.label,
                        default: value === s.action,
                    })),
            ),
    );
}
function navigation(s: Session, more = false): Row {
    const row = new ActionRowBuilder<ButtonBuilder>();
    if (["match", "lineup", "order", "penalties"].includes(s.stage)) row.addComponents(button(s, "back", "Voltar"));
    if (s.stage === "editions" || s.stage === "fixtures" || s.stage === "rankings")
        row.addComponents(button(s, "prev", "Anterior").setDisabled(s.page === 0), button(s, "next", "Próxima").setDisabled(!more));
    if (s.editionId && s.stage !== "editions") row.addComponents(button(s, "change-edition", "Trocar edição"));
    return row;
}
function payload(
    s: Session,
    title: string,
    description: string,
    rows: Row[] = [],
    extra: InteractionEditReplyOptions = {},
    more = false,
): PanelPayload {
    const embed = new EmbedBuilder()
        .setColor(COMPETITION_PANEL_COLOR)
        .setTitle(`Competições · ${title}`)
        .setDescription(`${s.notice ? `**${s.notice}**\n\n` : ""}${description}`.slice(0, 3900))
        .setImage(`attachment://${COMPETITION_PANEL_IMAGE}`)
        .setFooter({ text: "Painel interativo · respostas públicas · 10 minutos de inatividade" });
    return {
        content: "",
        attachments: [],
        embeds: [
            embed,
            ...(extra.embeds ?? []).map((item) => {
                const extraEmbed = EmbedBuilder.from(item);
                return extraEmbed.data.color === undefined ? extraEmbed.setColor(COMPETITION_TABLE_COLOR) : extraEmbed;
            }),
        ],
        files: [competitionHelpBanner(), ...(extra.files ?? [])],
        components: [...(s.stage === "editions" ? [] : [menu(s)]), ...rows, navigation(s, more)],
        allowedMentions: { parse: [] },
    };
}
async function editionData(client: DreemyClient, s: Session) {
    if (!s.editionId) throw new Error("Escolha uma competição no painel.");
    const data = await snapshot(client.prisma, s.editionId, s.guildId);
    if (data.edition.status === "draft") throw new Error("Esta edição ainda não foi publicada.");
    return data;
}
async function editions(client: DreemyClient, s: Session) {
    return client.prisma.dreemycompetitions_editions.findMany({
        where: { guildId: s.guildId, status: { not: "draft" } },
        orderBy: { createdAt: "desc" },
    });
}
async function capture(client: DreemyClient, s: Session, action: string, values: Record<string, string>, confirmed = false) {
    let result: string | InteractionEditReplyOptions = "Ação concluída.";
    await executeCompetitionPlayer(client, {
        user: { id: s.actorId },
        guildId: s.guildId,
        deferred: true,
        deferReply: async () => undefined,
        editReply: async (value) => {
            result = value;
        },
        options: {
            getSubcommand: () => action,
            getString: ((name: string) => values[name] ?? null) as {
                (name: string, required: true): string;
                (name: string, required?: boolean): string | null;
            },
            getBoolean: () => confirmed,
        },
    });
    return result;
}
function content(result: string | InteractionEditReplyOptions): { text: string; extra: InteractionEditReplyOptions } {
    return typeof result === "string"
        ? { text: result, extra: {} }
        : { text: typeof result.content === "string" ? result.content : "Confira o resultado abaixo.", extra: result };
}
async function matchState(client: DreemyClient, s: Session): Promise<StreetMatchState> {
    const data = await editionData(client, s);
    if (!data.games.some((g) => g.uuid === s.fixtureId)) throw new Error("Partida não encontrada nesta competição.");
    const row = await client.prisma.dreemyrp_street_matches.findUnique({ where: { competitionFixtureId: s.fixtureId! } });
    const state = readStreetState(row?.state, `fixture:${s.fixtureId}`);
    if (!state || state.competition?.guildId !== s.guildId || state.phase !== "penalties")
        throw new Error("A partida ainda não está em disputa de pênaltis.");
    return state;
}
async function render(client: DreemyClient, s: Session): Promise<PanelPayload> {
    const item = PLAYER_ACTIONS[s.action];
    if (s.stage === "editions") {
        const rows = await editions(client, s);
        s.page = Math.max(0, Math.min(s.page, Math.ceil(rows.length / 25) - 1));
        const page = rows.slice(s.page * 25, s.page * 25 + 25);
        const choices: Row[] = [];
        if (page.length)
            choices.push(
                new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(`${PLAYER_PANEL_PREFIX}edition:${s.token}`)
                        .setPlaceholder("Selecione a competição")
                        .addOptions(
                            page.map((e) => ({
                                label: `${e.name} · ${e.season}`.slice(0, 100),
                                value: e.uuid,
                                description: statusLabel(e.status).slice(0, 100),
                            })),
                        ),
                ),
            );
        if (page.length === 1)
            choices.push(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    button(s, "edition-first", `Abrir ${page[0].name}`, ButtonStyle.Primary),
                ),
            );
        return payload(
            s,
            "Escolha a competição",
            rows.length ? "Selecione uma edição para abrir a classificação." : "Nenhuma competição publicada neste servidor ainda.",
            choices,
            {},
            (s.page + 1) * 25 < rows.length,
        );
    }
    const data = await editionData(client, s);
    if (s.stage === "rankings") {
        const metric = s.action === "assistencias" ? "assists" : "goals";
        const rankings = await competitionPlayerRankings(client.prisma, data.edition.uuid, s.guildId);
        const players = orderedPlayers(rankings.players, metric);
        s.page = Math.max(0, Math.min(s.page, Math.ceil(players.length / PAGE_SIZE) - 1));
        const page = players.slice(s.page * PAGE_SIZE, (s.page + 1) * PAGE_SIZE);
        const unit = metric === "goals" ? "gol(s)" : "assistência(s)";
        const lines = page.map(
            (p) => `> **${p.rank}º** · <@${p.discordId}> — **${p[metric]} ${unit}**\n> *${p.clubs.join(" / ").slice(0, 180)}*`,
        );
        return payload(
            s,
            `${item.label} · ${data.edition.name} · ${data.edition.season}`,
            `${lines.join("\n\n") || "> *Nenhum jogador humano com registros nesta edição ainda.*"}\n\n` +
                `Página ${s.page + 1}/${Math.max(1, Math.ceil(players.length / PAGE_SIZE))} · Empates compartilham posição.\n` +
                "> *NPCs e cobranças da disputa de pênaltis ficam fora. Pênaltis durante a partida e prorrogação contam.*" +
                (rankings.inProgress
                    ? `\n> *Inclui gols já resolvidos de ${rankings.inProgress} jogo(s) em andamento; números provisórios.*`
                    : "") +
                (rankings.partial ? `\n> *${rankings.partial} jogo(s) com histórico parcial: somente eventos registrados entram.*` : "") +
                (rankings.unavailable
                    ? `\n> *${rankings.unavailable} jogo(s) encerrado(s) sem autoria confirmada, incluindo simulações ou correções de placar: nenhum número foi inventado.*`
                    : ""),
            [new ActionRowBuilder<ButtonBuilder>().addComponents(button(s, "rank-refresh", "Atualizar ranking"))],
            {},
            (s.page + 1) * PAGE_SIZE < players.length,
        );
    }
    if (s.stage === "table") {
        const table = await tablePayload(client, data.edition.uuid, s.guildId, s.group);
        const controls: Row[] = [];
        if (data.edition.format === "groups" && data.edition.stage === 0)
            controls.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button(s, "group", "Próximo grupo")));
        return {
            content: "",
            attachments: [],
            embeds: table.embeds,
            files: table.files,
            components: [menu(s), ...controls, navigation(s)],
            allowedMentions: { parse: [] },
        };
    }
    if (s.stage === "rights") {
        const rights = await client.prisma.dreemycompetitions_entitlements.findMany({ where: { editionId: data.edition.uuid }, take: 50 });
        return payload(
            s,
            `Vagas · ${data.edition.name}`,
            rights
                .map(
                    (r) =>
                        `**${data.teams.find((t) => t.uuid === r.participantId)?.name ?? "Clube"}** → ${(r.destination as { name: string }).name} · ${statusLabel(r.status)}`,
                )
                .join("\n\n") || "Nenhuma vaga confirmada. Os destinos são registrados no encerramento da edição.",
        );
    }
    const games = data.games
        .filter((g) => g.homeId !== g.awayId && g.status !== "cancelled")
        .filter((g) =>
            s.action === "escalar"
                ? ["scheduled", "lobby"].includes(g.status) &&
                  (workflowOf(data.edition.workflow).version !== 1 || g.round <= workflowOf(data.edition.workflow).activeRound)
                : s.action === "penalti" || s.action === "ordem-penaltis"
                  ? g.status === "live"
                  : true,
        );
    const name = (id: string) => data.teams.find((t) => t.uuid === id)?.name ?? "Clube";
    if (s.stage === "fixtures" && s.action === "jogos") {
        const rounds = [...new Set(games.map((g) => g.round))].sort((a, b) => a - b);
        if (s.page < 0) {
            const flow = workflowOf(data.edition.workflow);
            const pending = games.find((g) => !["done", "wo"].includes(g.status))?.round;
            const current =
                s.requestedRound ?? (flow.version === 1 && flow.activeRound > 0 ? flow.activeRound : (pending ?? rounds.at(-1)));
            s.requestedRound = undefined;
            s.page = Math.max(0, rounds.indexOf(current ?? rounds[0]));
        }
        s.page = rounds.length ? Math.max(0, Math.min(s.page, rounds.length - 1)) : 0;
        const round = rounds[s.page];
        const preseason = isPreseason(data.edition);
        const results = Boolean(s.posterResults);
        const roundGames = games.filter((g) => g.round === round);
        const eligible = preseason
            ? roundGames.filter((g) => {
                  const finished = ["done", "wo"].includes(g.status);
                  return results ? finished && g.homeGoals !== null && g.awayGoals !== null : !finished;
              })
            : roundGames;
        const totalPages = Math.max(1, Math.ceil(eligible.length / 4));
        const posterPage = Math.min(s.posterPage ?? 0, totalPages - 1);
        s.posterPage = posterPage;
        const page = preseason ? eligible.slice(posterPage * 4, (posterPage + 1) * 4) : eligible;
        if (round === undefined) return payload(s, `${item.label} · ${data.edition.name}`, "Nenhuma partida disponível para esta ação.");
        const matches = page.map((g) => {
            const home = data.teams.find((t) => t.uuid === g.homeId);
            const away = data.teams.find((t) => t.uuid === g.awayId);
            return {
                home: home?.name ?? "Clube",
                away: away?.name ?? "Clube",
                homeCrest: home?.crestUrl,
                awayCrest: away?.crestUrl,
                score: g.homeGoals !== null && g.awayGoals !== null ? { home: g.homeGoals, away: g.awayGoals } : undefined,
            };
        });
        const image = preseason
            ? await preseasonPoster(round, matches, results, posterPage, totalPages)
            : await roundPoster(round, matches);
        const posterControls = new ActionRowBuilder<ButtonBuilder>().addComponents(
            button(s, "poster-prev", "←").setDisabled(posterPage === 0),
            button(s, "poster-next", "→").setDisabled(posterPage + 1 >= totalPages),
            button(s, "poster-mode", results ? "Calendário" : "Resultados"),
        );
        const fileName = preseason
            ? `pre-temporada-${results ? "resultados" : "calendario"}-${round}-${posterPage + 1}.png`
            : ROUND_POSTER_FILE;
        const embed = new EmbedBuilder().setColor(preseason ? 0xe5a629 : COMPETITION_TABLE_COLOR).setImage(`attachment://${fileName}`);
        return {
            content: "",
            attachments: [],
            embeds: [embed],
            files: [new AttachmentBuilder(image, { name: fileName })],
            components: [menu(s), ...(preseason ? [posterControls] : []), navigation(s, s.page + 1 < rounds.length)],
            allowedMentions: { parse: [] },
        };
    }
    if (s.stage === "fixtures") {
        s.page = Math.max(0, Math.min(s.page, Math.ceil(games.length / PAGE_SIZE) - 1));
        const page = games.slice(s.page * PAGE_SIZE, (s.page + 1) * PAGE_SIZE);
        const choices: Row[] = [];
        if (page.length)
            choices.push(
                new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(`${PLAYER_PANEL_PREFIX}fixture:${s.token}`)
                        .setPlaceholder("Escolha a partida")
                        .addOptions(
                            page.map((g) => ({
                                label: `${name(g.homeId)} × ${name(g.awayId)}`.slice(0, 100),
                                value: g.uuid,
                                description: `Rodada ${g.round} · ${statusLabel(g.status)}`.slice(0, 100),
                            })),
                        ),
                ),
            );
        return payload(
            s,
            `${item.label} · ${data.edition.name}`,
            page
                .map(
                    (g) =>
                        `**Rodada ${g.round} · ${name(g.homeId)} ${g.homeGoals ?? "–"} × ${g.awayGoals ?? "–"} ${name(g.awayId)}**\n${statusLabel(g.status)}${g.scheduledAt ? ` · <t:${Math.floor(g.scheduledAt.getTime() / 1000)}:f>` : ""}`,
                )
                .join("\n\n") || "Nenhuma partida disponível para esta ação.",
            choices,
            {},
            (s.page + 1) * PAGE_SIZE < games.length,
        );
    }
    const game = data.games.find((g) => g.uuid === s.fixtureId);
    if (!game) throw new Error("Escolha uma partida válida.");
    const title = `${name(game.homeId)} × ${name(game.awayId)}`;
    if (s.stage === "match") {
        const result = content(await capture(client, s, "jogo", { id: game.uuid }));
        return {
            ...payload(s, title, result.text, [], result.extra),
            components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button(s, "back", "Voltar"))],
        };
    }
    if (s.stage === "lineup")
        return payload(
            s,
            `Escalação · ${title}`,
            `Capitão: selecione de 1 a 7 humanos do seu clube. NPCs completam as vagas.\n\n**Selecionados:** ${s.players.map((id) => `<@${id}>`).join(", ") || "nenhum"}\n\nSalvar guarda a lista; Confirmar prontidão deixa seu time pronto para iniciar na data agendada.`,
            [
                new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
                    new UserSelectMenuBuilder()
                        .setCustomId(`${PLAYER_PANEL_PREFIX}players:${s.token}`)
                        .setPlaceholder("Escolha os jogadores do clube")
                        .setMinValues(1)
                        .setMaxValues(7),
                ),
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    button(s, "save", "Salvar escalação"),
                    button(s, "confirm", "Confirmar prontidão", ButtonStyle.Success),
                ),
            ],
        );
    const state = await matchState(client, s);
    if (s.stage === "order") {
        const side = state.homeCaptain === s.actorId ? "home" : state.awayCaptain === s.actorId ? "away" : null;
        if (!side) throw new Error("Somente o capitão desta escalação pode ordenar os cobradores.");
        const humans = activeHumans(state, side);
        return payload(
            s,
            `Ordem dos pênaltis · ${title}`,
            `Selecione **um jogador por vez**, na ordem em que cada um deve cobrar. Inclua todos os humanos aptos; NPCs restantes completam a ordem.\n\n${s.players.map((id, index) => `${index + 1}. <@${id}>`).join("\n") || "Nenhum cobrador selecionado."}\n\n${s.players.length}/${humans.length} humanos escolhidos.`,
            [
                ...(humans.length
                    ? [
                          new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
                              new UserSelectMenuBuilder()
                                  .setCustomId(`${PLAYER_PANEL_PREFIX}order-player:${s.token}`)
                                  .setPlaceholder("Escolha o próximo cobrador")
                                  .setMinValues(1)
                                  .setMaxValues(1),
                          ),
                      ]
                    : []),
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    button(s, "undo", "Desfazer último"),
                    button(s, "clear", "Limpar"),
                    button(s, "order-confirm", "Confirmar ordem", ButtonStyle.Success),
                ),
            ],
        );
    }
    const shootout = state.competition!.shootout!;
    return payload(
        s,
        `Pênaltis · ${title}`,
        `**Placar:** ${shootout.kicks.filter((k) => k.side === "home" && k.scored).length}–${shootout.kicks.filter((k) => k.side === "away" && k.scored).length}\n**Ordens:** Casa ${shootout.ready.home ? "pronta" : "pendente"} · Fora ${shootout.ready.away ? "pronta" : "pendente"}\n\n${shootout.pending ? "A cobrança aguarda a defesa do goleiro." : "Aguarda o cobrador da vez."}\nEscolha sua ação. O bot valida sua vez e depois oferece o botão **Rolar**.`,
        [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
                button(s, "kick", "Cobrar pênalti", ButtonStyle.Primary),
                button(s, "save-penalty", "Defender pênalti", ButtonStyle.Primary),
                button(s, "order-current", "Definir ordem"),
            ),
        ],
    );
}
async function selectEdition(client: DreemyClient, s: Session, id: string) {
    s.editionId = id;
    s.fixtureId = undefined;
    s.players = [];
    s.page = 0;
    s.group = 0;
    s.posterPage = 0;
    s.posterResults = false;
    const data = await editionData(client, s);
    s.leagueOnly = data.edition.format === "league";
    s.preseason = isPreseason(data.edition);
    if (s.preseason && !VISIBLE_ACTIONS.has(s.action)) s.action = s.action === "listar" ? "ver" : "jogos";
    if (s.leagueOnly && SHOOTOUT_ACTIONS.includes(s.action)) s.action = "jogos";
    if (s.action === "jogos") s.page = -1;
    s.stage =
        s.action === "artilharia" || s.action === "assistencias"
            ? "rankings"
            : s.action === "ver" || s.action === "listar"
              ? "table"
              : s.action === "vagas"
                ? "rights"
                : "fixtures";
}
async function openAction(client: DreemyClient, s: Session) {
    if (s.editionId && s.action !== "listar") return selectEdition(client, s, s.editionId);
    s.stage = "editions";
    s.page = 0;
    s.players = [];
    s.fixtureId = undefined;
    s.editionId = undefined;
    s.leagueOnly = false;
    s.preseason = false;
}
export async function preseasonRoundNotice(
    client: DreemyClient,
    edition: { uuid: string; guildId: string },
    actorId: string,
    round: number,
    results: boolean,
) {
    const session = create(actorId, edition.guildId);
    session.editionId = edition.uuid;
    session.action = "jogos";
    session.stage = "fixtures";
    session.page = -1;
    session.requestedRound = round;
    session.posterResults = results;
    session.preseason = true;
    return render(client, session);
}

export async function openCompetitionPanel(client: DreemyClient, interaction: ChatInputCommandInteraction): Promise<void> {
    if (!interaction.guildId) throw new Error("Abra o painel no servidor.");
    const s = create(interaction.user.id, interaction.guildId);
    await interaction.reply(await render(client, s));
}
export async function handlePlayerCompetitionPanel(client: DreemyClient, i: Component): Promise<boolean> {
    const legacy = i.customId.startsWith(LEGACY_PREFIX);
    if (!legacy && !i.customId.startsWith(PLAYER_PANEL_PREFIX)) return false;
    if (!i.guildId) return false;
    const [op, token] = i.customId.slice(PLAYER_PANEL_PREFIX.length).split(":");
    const original = sessions.get(token);
    let s = original && original.expires > Date.now() && original.guildId === i.guildId ? original : create(i.user.id, i.guildId);
    const fork = legacy || s.actorId !== i.user.id || i.message.flags.has(MessageFlags.Ephemeral);
    if (fork) {
        s = {
            ...create(i.user.id, i.guildId),
            action: s.action,
            stage: s.stage,
            editionId: s.editionId,
            fixtureId: s.fixtureId,
            page: s.page,
            group: s.group,
        };
        sessions.set(s.token, s);
    }
    if (s.busy) {
        await i.deferUpdate();
        return true;
    }
    s.busy = true;
    s.expires = Date.now() + TTL;
    try {
        if (await isUserBlacklisted(client, i.user.id)) throw new Error("Seu acesso ao bot está bloqueado.");
        if ((op === "kick" || op === "save-penalty") && !legacy) {
            const defend = op === "save-penalty";
            if (!s.fixtureId) throw new Error("Escolha uma partida.");
            const fixtureId = s.fixtureId;
            const rollSession = create(i.user.id, s.guildId);
            Object.assign(rollSession, { action: "penalti", stage: "penalties", editionId: s.editionId, fixtureId });
            await announceCompetitionPenaltyRoll(client, i as ButtonInteraction, fixtureId, defend, async () => {
                const result = content(await capture(client, rollSession, "penalti", { jogo: fixtureId, acao: defend ? "save" : "kick" }));
                await i.editReply(
                    payload(
                        rollSession,
                        "Resultado dos pênaltis",
                        result.text,
                        [
                            new ActionRowBuilder<ButtonBuilder>().addComponents(
                                button(rollSession, "penalties-current", "Atualizar disputa"),
                            ),
                        ],
                        result.extra,
                    ),
                );
            });
            return true;
        }
        if (fork) await i.deferReply();
        else await i.deferUpdate();
        s.notice = undefined;
        const selected = "values" in i ? i.values[0] : undefined;
        if (legacy) {
            s.stage = "editions";
            s.action = selected && Object.hasOwn(PLAYER_ACTIONS, selected) ? (selected as Action) : "listar";
        } else if (op === "action" && selected && Object.hasOwn(PLAYER_ACTIONS, selected)) {
            s.action = selected as Action;
            await openAction(client, s);
        } else if (op === "change-edition" || op === "home") {
            s.action = "listar";
            await openAction(client, s);
        } else if (op === "table" || op === "games" || op === "lineup") {
            s.action = op === "table" ? "ver" : op === "games" ? "jogos" : "escalar";
            await openAction(client, s);
        } else if (op === "edition" && selected) await selectEdition(client, s, selected);
        else if (op === "edition-first") {
            const list = await editions(client, s);
            const e = list[s.page * 25];
            if (e) await selectEdition(client, s, e.uuid);
        } else if (op === "fixture" && selected && s.action !== "jogos") {
            const data = await editionData(client, s);
            if (!data.games.some((g) => g.uuid === selected)) throw new Error("Partida inválida.");
            s.fixtureId = selected;
            s.players = [];
            s.stage =
                s.action === "escalar"
                    ? "lineup"
                    : s.action === "ordem-penaltis"
                      ? "order"
                      : s.action === "penalti"
                        ? "penalties"
                        : "match";
        } else if (op === "next" || op === "prev") {
            s.page = Math.max(0, s.page + (op === "next" ? 1 : -1));
            s.posterPage = 0;
        } else if (["poster-mode", "poster-next", "poster-prev"].includes(op) && s.stage === "fixtures" && s.action === "jogos") {
            if (op === "poster-mode") {
                s.posterResults = !s.posterResults;
                s.posterPage = 0;
            } else if (op === "poster-next" || op === "poster-prev") {
                s.posterPage = Math.max(0, (s.posterPage ?? 0) + (op === "poster-next" ? 1 : -1));
            }
        } else if (op === "rank-refresh") s.stage = "rankings";
        else if (op === "group") {
            const data = await editionData(client, s);
            s.group = (s.group + 1) % data.config.groups;
        } else if (op === "lineup-current") {
            s.stage = "lineup";
            s.players = [];
        } else if (op === "order-current") {
            s.stage = "order";
            s.players = [];
        } else if (op === "penalties-current") s.stage = "penalties";
        else if (op === "players" && "values" in i) {
            s.players = [...new Set(i.values)];
            if (s.players.length > 7) throw new Error("Escolha até sete jogadores.");
        } else if (op === "order-player" && selected) {
            const state = await matchState(client, s);
            const side = state.homeCaptain === i.user.id ? "home" : state.awayCaptain === i.user.id ? "away" : null;
            if (!side || !activeHumans(state, side).includes(selected)) throw new Error("Escolha um humano apto da sua escalação.");
            if (s.players.includes(selected)) throw new Error("Esse jogador já está na ordem.");
            s.players.push(selected);
        } else if (op === "undo") s.players.pop();
        else if (op === "clear") s.players = [];
        else if (op === "save" || op === "confirm" || op === "order-confirm") {
            if (fork) {
                s.notice = "Escolha os jogadores no seu próprio painel antes de confirmar.";
            } else {
                const data = await editionData(client, s);
                if (!data.games.some((g) => g.uuid === s.fixtureId)) throw new Error("Partida inválida.");
                const result = content(
                    await capture(
                        client,
                        s,
                        op === "order-confirm" ? "ordem-penaltis" : "escalar",
                        { jogo: s.fixtureId!, jogadores: s.players.join(",") },
                        op === "confirm",
                    ),
                );
                s.notice = result.text;
            }
        } else if (op === "back") {
            if (["editions", "fixtures", "table", "rights", "rankings"].includes(s.stage)) {
                s.action = "listar";
                await openAction(client, s);
            } else s.stage = "fixtures";
        }
        await i.editReply(await render(client, s));
    } catch (error) {
        const message = competitionError(error);
        let errorPayload = payload(s, "Não foi possível concluir", message);
        try {
            s.notice = message;
            errorPayload = await render(client, s);
        } catch {
            // Invalid or no longer available selections still retain Back/Home controls.
        }
        if (!i.deferred && !i.replied) await i.reply(errorPayload);
        else await i.editReply(errorPayload);
    } finally {
        s.busy = false;
    }
    return true;
}
