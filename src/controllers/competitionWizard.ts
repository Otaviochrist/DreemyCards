import { randomUUID } from "node:crypto";
import { preseasonClubs, preseasonGroupOptions, validatePreseason, type PreseasonSetup } from "../config/preseason";
import { SERIE_A_CLUBS } from "../config/serieA";
import {
    AttachmentBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    ModalBuilder,
    LabelBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    UserSelectMenuBuilder,
    type ButtonInteraction,
    type StringSelectMenuInteraction,
    type ModalSubmitInteraction,
    type InteractionEditReplyOptions,
} from "discord.js";
import type DreemyClient from "../client";
import { COMPETITION_PANEL_COLOR } from "./competitionHelpUi";
import { isAdminInteraction, isUserBlacklisted } from "../security/authorization";
import {
    competitionError,
    configOf,
    formatLabel,
    statusLabel,
    type CompetitionFormat,
    type StaffActor,
    type Zone,
} from "../competitions/config";
import {
    wizardData,
    saveSetup,
    prepareWizardAction,
    confirmWizardAction,
    setFinalOrder,
    gameName,
    batchGames,
    type WizardData,
    type WizardAction,
} from "../competitions/workflow";
import { SETUP_STEPS, publicationProblems, type SetupStep, isComplete } from "../competitions/workflowState";
import { createEdition } from "../competitions/service";
import { standings } from "../competitions/standings";
import { setLineup } from "../competitions/live";
import { competitionCreateModal, competitionCreateValues } from "./competitionCreateUi";
import { competitionTemplateData } from "../config/competitionTemplates";
import { validateCompetitionChannel } from "../competitions/channels";

export const WIZARD_PREFIX = "admin:flow:";
type Interaction = ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;
type Row = ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>;
const actor = (i: Interaction | StringSelectMenuInteraction): StaffActor => ({
    id: i.user.id,
    guildId: i.guildId!,
    staff: isAdminInteraction(i),
});
const custom = (op: string, id = "-", arg = "-", hash = "-") => `${WIZARD_PREFIX}${op}:${id}:${arg}:${hash}`;
const btn = (op: string, label: string, id = "-", arg = "-", hash = "-", style = ButtonStyle.Secondary) =>
    new ButtonBuilder()
        .setCustomId(custom(op, id, arg, hash))
        .setLabel(label)
        .setStyle(style);
const buttons = (...items: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(items);
const menu = (
    op: string,
    label: string,
    options: { label: string; value: string; description?: string }[],
    id = "-",
    arg = "-",
    hash = "-",
) =>
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(custom(op, id, arg, hash))
            .setPlaceholder(label)
            .addOptions(options),
    );
const labels: Record<string, string> = {
    clubes: "1 · Clubes e forças",
    regras: "2 · Regras e desempates",
    vagas: "3 · Vagas e destinos",
    premios: "4 · Prêmios",
    revisao: "5 · Revisar e publicar",
};
function payload(title: string, description: string, rows: Row[] = []): InteractionEditReplyOptions {
    const full = description.length > 3900;
    return {
        attachments: [],
        files: full ? [new AttachmentBuilder(Buffer.from(description), { name: "resumo-competicao.txt" })] : [],
        content: "",
        embeds: [
            new EmbedBuilder()
                .setColor(COMPETITION_PANEL_COLOR)
                .setTitle(title.slice(0, 256))
                .setDescription(full ? `${description.slice(0, 3800)}\n\n**Resumo completo no arquivo em anexo.**` : description)
                .setFooter({ text: "Administração · progresso salvo · nenhuma alteração publica sozinha" }),
        ],
        components: rows.slice(0, 5),
        allowedMentions: { parse: [] },
    };
}
function text(id: string, label: string, value?: string, required = true) {
    const field = new TextInputBuilder().setCustomId(id).setStyle(TextInputStyle.Short).setRequired(required).setMaxLength(200);
    if (value) field.setValue(value);
    return new LabelBuilder().setLabel(label).setTextInputComponent(field);
}
function dropdown(id: string, label: string, options: { label: string; value: string }[]) {
    return new LabelBuilder()
        .setLabel(label)
        .setStringSelectMenuComponent(
            new StringSelectMenuBuilder().setCustomId(id).setRequired(true).setMinValues(1).setMaxValues(1).addOptions(options),
        );
}
const modal = (op: string, d: WizardData, title: string, fields: LabelBuilder[], arg = "-") =>
    new ModalBuilder()
        .setCustomId(custom(op, d.edition.uuid, arg, d.fingerprint))
        .setTitle(title)
        .addLabelComponents(fields);
function money(raw: string) {
    if (!/^\d{1,15}$/.test(raw)) throw new Error("Informe reais inteiros positivos ou zero, sem separadores.");
    return raw;
}
export async function wizardHome(client: DreemyClient, guildId: string, page = 0) {
    const editions = await client.prisma.dreemycompetitions_editions.findMany({
        where: { guildId },
        orderBy: [{ createdAt: "desc" }, { uuid: "asc" }],
        skip: page * 25,
        take: 26,
    });
    const rows: Row[] = [];
    if (editions.length)
        rows.push(
            menu(
                "edition",
                "Continuar uma competição",
                editions
                    .slice(0, 25)
                    .map((e) => ({ label: `${e.name} · ${e.season}`.slice(0, 100), value: e.uuid, description: statusLabel(e.status) })),
            ),
        );
    rows.push(
        buttons(
            btn("create", "Criar nova edição", "-", "-", "-", ButtonStyle.Primary),
            btn("list", "Anterior", "-", String(Math.max(0, page - 1))).setDisabled(page === 0),
            btn("list", "Próxima", "-", String(page + 1)).setDisabled(editions.length < 26),
        ),
    );
    return payload(
        "Gerenciar competições",
        "Escolha uma edição para continuar de onde parou ou crie uma nova.\n\nPreparação → revisão e publicação → rodadas → encerramento.\nCada etapa é salva no campeonato e pode ser retomada após reiniciar o bot.",
        rows,
    );
}
export async function renderWizard(
    client: DreemyClient,
    staff: StaffActor,
    id: string,
    requested?: string,
): Promise<InteractionEditReplyOptions> {
    const d = await wizardData(client.prisma, staff, id),
        e = d.edition,
        w = d.workflow,
        c = configOf(e.config);
    const home = buttons(btn("list", "Competições"), btn("view", "Atualizar", id), btn("history", "Histórico da staff", id, "0"));
    if (w.version !== 1)
        return payload(
            `${e.name} · retomar edição`,
            "Esta edição foi criada antes do assistente. Ative as etapas para controlar novas rodadas sem apagar jogos, resultados ou pagamentos existentes.\n\nA rodada de controle será definida pelo último jogo iniciado ou concluído; pendências anteriores ficarão visíveis.",
            [buttons(btn("prepare", "Conferir ativação", id, "adopt", d.fingerprint, ButtonStyle.Primary)), home],
        );
    const formatSummary = [
        formatLabel(e.format),
        ...(e.format === "knockout" ? [] : [c.turns === 2 ? "turno e returno" : "turno único"]),
        ...(e.format === "groups" ? [`${c.groups} grupos · ${c.advancePerGroup} classificados por grupo`] : []),
        ...(e.format === "league" ? [] : [c.legs === 2 ? "mata-mata de ida e volta" : "mata-mata em jogo único"]),
    ].join(" · ");
    if (e.status === "draft") {
        const next = SETUP_STEPS.find((step) => !w.confirmed.includes(step)) ?? "revisao";
        const unlocked = [
            ...SETUP_STEPS.slice(0, next === "revisao" ? 4 : SETUP_STEPS.indexOf(next) + 1),
            ...(next === "revisao" ? ["revisao"] : []),
        ];
        const step = requested && unlocked.includes(requested as SetupStep) ? requested : next;
        const nav = menu(
            "step",
            "Etapa da preparação",
            unlocked.map((s) => ({ label: `${w.confirmed.includes(s as SetupStep) ? "✓ " : ""}${labels[s]}`, value: s })),
            id,
        );
        const rows: Row[] = [];
        let description = "";
        if (step === "clubes") {
            description = `**${d.teams.length} clubes** · forças da edição\n${d.teams.map((t) => `${t.name}: **${t.npcConst}**`).join("\n")}\n\nSelecione um clube para ajustar sua força, ou confirme a lista.`;
            if (d.teams.length)
                rows.push(
                    menu(
                        "strength",
                        "Alterar força de um clube",
                        d.teams.map((t) => ({ label: `${t.name} · força ${t.npcConst}`, value: t.uuid })),
                        id,
                        "-",
                        d.fingerprint,
                    ),
                );
        }
        if (step === "regras") {
            const names = { won: "vitórias", gd: "saldo de gols", gf: "gols marcados" };
            description = `**${formatSummary}**\nDesempates: ${(c.tieCriteria ?? ["won", "gd", "gf"]).map((k) => names[k]).join(" → ")}. Persistindo igualdade, a staff confirma a ordem final antes de encerrar.\n\nDepois da publicação, as regras ficam fixas.`;
            if (e.format !== "knockout") rows.push(buttons(btn("rules", "Ajustar turnos e desempates", id, "-", d.fingerprint)));
        }
        if (step === "vagas") {
            description = `${c.zones.map((z) => `${z.from}º–${z.to}º · **${z.name}** → ${z.destination?.name ?? "sem destino"}`).join("\n") || "Nenhuma vaga configurada."}\n\nAdicione faixas de classificação ou confirme explicitamente que esta edição não terá vagas.`;
            rows.push(
                buttons(
                    btn("zone", "Adicionar/editar faixa", id, "-", d.fingerprint),
                    btn("empty", "Sem vagas", id, "vagas", d.fingerprint),
                ),
            );
            if (c.zones.length)
                rows.push(
                    menu(
                        "removezone",
                        "Remover uma faixa",
                        c.zones.map((z) => ({ label: `${z.from}º–${z.to}º ${z.name}`, value: z.id })),
                        id,
                        "-",
                        d.fingerprint,
                    ),
                );
        }
        if (step === "premios") {
            description = `${c.prizes.map((p) => `${p.position}º: **R$${p.amount}** transferências · **+R$${p.salary ?? "0"}/semana** salarial`).join("\n") || "Nenhum prêmio configurado."}\n\nTransferências: crédito único ao encerrar. Salarial: bônus no teto semanal, válido só na próxima temporada financeira. Os prêmios pertencem aos clubes, mesmo sem dono humano.`;
            rows.push(
                buttons(
                    btn("prize", "Adicionar/editar prêmio", id, "-", d.fingerprint),
                    btn("empty", "Sem premiação", id, "premios", d.fingerprint),
                ),
            );
            if (c.prizes.length)
                rows.push(
                    menu(
                        "removeprize",
                        "Remover prêmio",
                        c.prizes.map((p) => ({ label: `${p.position}º lugar`, value: String(p.position) })),
                        id,
                        "-",
                        d.fingerprint,
                    ),
                );
        }
        if (step === "revisao") {
            const problems = publicationProblems(e, d.teams);
            description = `**${e.name} · ${e.season}**\nCanal: <#${e.channelId}>\n${d.teams.length} clubes · ${formatSummary}\nDesempates: ${(c.tieCriteria ?? ["won", "gd", "gf"]).join(" → ")}\n\n**Clubes e forças**\n${d.teams.map((t) => `${t.name}: ${t.npcConst}`).join(" · ")}\n\n**Vagas**\n${c.zones.map((z) => `${z.from}º–${z.to}º ${z.name}: ${z.destination?.name}`).join("\n") || "Sem vagas (confirmado)."}\n\n**Prêmios**\n${c.prizes.map((p) => `${p.position}º: R$${p.amount} + R$${p.salary ?? "0"}/semana na próxima temporada`).join("\n") || "Sem premiação (confirmado)."}\n\n${problems.length ? problems.join("\n") : "Etapas conferidas. Publicar fixará a configuração; a staff liberará cada rodada."}`;
            rows.push(
                buttons(
                    btn("prepare", "Conferir publicação", id, "publish", d.fingerprint, ButtonStyle.Success).setDisabled(
                        problems.length > 0,
                    ),
                ),
            );
        } else rows.push(buttons(btn("stepdone", `Confirmar ${step} e continuar`, id, step, d.fingerprint, ButtonStyle.Success)));
        return payload(`${e.name} · ${labels[step]}`, description, [nav, ...rows, home]);
    }
    const current = d.games.filter((g) => g.round === w.activeRound),
        pending = d.games.filter((g) => !isComplete(g) && g.round <= w.activeRound);
    const finished = d.games.every(isComplete),
        rows: Row[] = [];
    if (e.status === "open") {
        rows.push(
            buttons(
                ...(w.activeRound === w.closedRound && w.activeRound < d.lastRound
                    ? [btn("prepare", "Abrir próxima rodada", id, "open", d.fingerprint, ButtonStyle.Success)]
                    : []),
                ...(w.activeRound > w.closedRound
                    ? [btn("prepare", "Concluir rodada", id, "finish", d.fingerprint, ButtonStyle.Primary)]
                    : []),
                ...(batchGames(d).length ? [btn("prepare", "Simular jogos entre bots", id, "batch", d.fingerprint)] : []),
            ),
        );
        if (!rows[0].components.length) rows.pop();
        if (finished && w.closedRound === d.lastRound)
            rows.push(buttons(btn("prepare", "Conferir encerramento e prêmios", id, "close", d.fingerprint, ButtonStyle.Success)));
    }
    if (finished && ["open", "review"].includes(e.status)) rows.push(buttons(btn("ties", "Resolver igualdade final", id)));
    if (e.status === "review")
        rows.push(buttons(btn("prepare", "Conferir diferenças de premiação", id, "reconcile", d.fingerprint, ButtonStyle.Danger)));
    rows.push(buttons(btn("games", e.prizesPaidAt ? "Revisão excepcional de resultado" : "Gerenciar partidas", id, "0")));
    const late = pending.filter((g) => g.round < w.activeRound);
    const rowsText = current
        .map((g) => `${gameName(d, g.uuid)} · ${statusLabel(g.status)}${g.homeGoals !== null ? ` ${g.homeGoals}–${g.awayGoals}` : ""}`)
        .join("\n");
    return payload(
        `${e.name} · ${statusLabel(e.status)}`,
        `**${e.season} · rodada ${w.activeRound || "a liberar"}/${d.lastRound}**\nÚltima rodada concluída pela staff: ${w.closedRound}.\n\n${rowsText || "Aguardando liberação da primeira rodada."}\n\n**Atrasados:** ${late.length ? late.map((g) => `${gameName(d, g.uuid)} — limite: fim da R${g.round + 1}`).join("\n") : "nenhum"}\n\n**Pendentes nas rodadas liberadas:** ${pending.length}.\nHumano × humano pode atrasar uma rodada. A ordem de disputa é livre; cada jogador participa de um jogo ativo por vez. Clube humano continua humano quando seu capitão está offline.\n${e.prizesPaidAt ? "Prêmios já registrados; correções exigem revisão e conciliação separada." : "Abertura e encerramento das rodadas exigem confirmação da staff."}`,
        [...rows, home],
    );
}
async function showGames(client: DreemyClient, staff: StaffActor, id: string, page: number) {
    const d = await wizardData(client.prisma, staff, id);
    const games = d.games.filter((g) => g.round <= d.workflow.activeRound || d.edition.prizesPaidAt);
    const list = games.slice(page * 25, page * 25 + 25);
    const rows: Row[] = [];
    if (list.length)
        rows.push(
            menu(
                "game",
                "Escolha a partida",
                list.map((g) => ({
                    label: gameName(d, g.uuid).slice(0, 100),
                    description: `${statusLabel(g.status)} · ${g.homeGoals ?? "—"}–${g.awayGoals ?? "—"}`,
                    value: g.uuid,
                })),
                id,
            ),
        );
    rows.push(
        buttons(
            btn("games", "Anterior", id, String(Math.max(0, page - 1))).setDisabled(page === 0),
            btn("games", "Próxima", id, String(page + 1)).setDisabled(games.length <= (page + 1) * 25),
            btn("view", "Voltar", id),
        ),
    );
    return payload(
        "Partidas da competição",
        "Escolha um confronto para escalar pela staff, simular ou registrar/corrigir resultado. Rodadas ainda não liberadas ficam fora desta lista.",
        rows,
    );
}
async function showGame(client: DreemyClient, staff: StaffActor, id: string, fixtureId: string) {
    const d = await wizardData(client.prisma, staff, id),
        f = d.games.find((g) => g.uuid === fixtureId);
    if (!f) throw new Error("Partida não encontrada.");
    const rows: Row[] = [];
    if (!isComplete(f) && d.edition.status === "open") {
        if (f.status !== "live") rows.push(buttons(btn("lineup", "Escalar/confirmar pela staff", id, fixtureId, d.fingerprint)));
        rows.push(
            buttons(btn("simulate", f.status === "live" ? "Interromper e simular" : "Simular partida", id, fixtureId, d.fingerprint)),
        );
    }
    rows.push(
        buttons(
            btn(
                "result",
                d.edition.prizesPaidAt
                    ? "Revisão excepcional"
                    : f.status === "live"
                      ? "Interromper e registrar placar"
                      : "Registrar/corrigir resultado",
                id,
                fixtureId,
                d.fingerprint,
            ),
            btn("games", "Voltar", id, "0"),
        ),
    );
    return payload(
        gameName(d, fixtureId),
        `**${statusLabel(f.status)} · ${f.homeGoals ?? "—"}–${f.awayGoals ?? "—"}**\n\nSimulações usam a força dos clubes, sem XP ou efeitos de lesão. Interromper uma partida ativa exige motivo e confirmação. Resultados administrativos e correções ficam no histórico da staff.`,
        rows,
    );
}
async function confirmation(client: DreemyClient, i: Interaction, id: string, expected: string, action: WizardAction) {
    if (action.type === "publish") {
        const d = await wizardData(client.prisma, actor(i), id);
        await validateCompetitionChannel(client, d.edition.channelId, i.guildId!);
    }
    const pending = await prepareWizardAction(client.prisma, actor(i), id, expected, action);
    // Os 20 confrontos de uma simulação e a revisão de pagamentos cabem no embed; detalhes integrais ficam no registro persistente.
    await i.editReply(
        payload("Confira antes de confirmar", pending.summary.join("\n"), [
            buttons(
                btn("confirm", "Confirmar e executar", pending.token, "-", "-", ButtonStyle.Danger),
                btn("view", "Cancelar / voltar", id),
            ),
        ]),
    );
}
type PreseasonSession = {
    owner: string;
    guildId: string;
    season: string;
    channelId: string;
    expires: number;
    stage: "clubs" | "rules";
    format?: CompetitionFormat;
    setup: PreseasonSetup;
};

const preseasonSessions = new Map<string, PreseasonSession>();

function preseasonScreen(id: string, session: PreseasonSession) {
    const clubs = preseasonClubs(session.setup.removed);
    const groups = preseasonGroupOptions(clubs.length);
    const choices = (op: string, placeholder: string, options: { label: string; value: string; default?: boolean }[]) =>
        menu(op, placeholder, options, id);
    const description = `**Temporada ${session.season} · <#${session.channelId}>**\n${clubs.length} clubes: ${clubs.join(", ") || "nenhum"}`;
    if (session.stage === "clubs") {
        return payload(
            "Pré-temporada · Clubes e formato",
            description + "\n\nMarque os clubes que deseja remover. Desmarque para incluí-los novamente.",
            [
                new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(custom("pre-clubs", id))
                        .setPlaceholder("Remover clubes da Série A")
                        .setMinValues(0)
                        .setMaxValues(SERIE_A_CLUBS.length)
                        .addOptions(
                            SERIE_A_CLUBS.map((name) => ({ label: name, value: name, default: session.setup.removed.includes(name) })),
                        ),
                ),
                choices(
                    "pre-format",
                    "Escolha o formato",
                    (["league", "knockout", "groups"] as const).map((format) => ({
                        label: formatLabel(format),
                        value: format,
                        default: session.format === format,
                    })),
                ),
                buttons(
                    btn("pre-rules", "Continuar", id, "-", "-", ButtonStyle.Primary).setDisabled(
                        clubs.length < 2 || !session.format || (session.format === "groups" && !groups.length),
                    ),
                ),
            ],
        );
    }
    const rows: Row[] = [];
    if (session.format !== "knockout")
        rows.push(
            choices("pre-turns", "Escolha os turnos", [
                { label: "Turno único", value: "1", default: session.setup.turns === 1 },
                { label: "Turno e returno", value: "2", default: session.setup.turns === 2 },
            ]),
        );
    if (session.format !== "league")
        rows.push(
            choices("pre-legs", "Escolha os jogos do mata-mata", [
                { label: "Jogo único", value: "1", default: session.setup.legs === 1 },
                { label: "Ida e volta", value: "2", default: session.setup.legs === 2 },
            ]),
        );
    if (session.format === "groups")
        rows.push(
            choices(
                "pre-groups",
                "Ajustar grupos e classificados",
                groups.map((choice) => ({
                    label: `${choice.groups} grupos de ${clubs.length / choice.groups} · ${choice.advancePerGroup} por grupo`,
                    value: `${choice.groups}-${choice.advancePerGroup}`,
                    default: session.setup.groups === choice.groups && session.setup.advancePerGroup === choice.advancePerGroup,
                })),
            ),
        );
    rows.push(
        buttons(
            btn("pre-back", "Voltar", id),
            btn("pre-save", "Criar rascunho", id, "-", "-", ButtonStyle.Primary).setDisabled(
                (session.format !== "knockout" && !session.setup.turns) || (session.format !== "league" && !session.setup.legs),
            ),
        ),
    );
    const groupSummary =
        session.format === "groups"
            ? `\nDivisão sugerida ou selecionada: ${session.setup.groups} grupos · ${session.setup.advancePerGroup} classificados por grupo.`
            : "";
    return payload(
        "Pré-temporada · Regras",
        `${description}\n\n**${formatLabel(session.format!)}**${groupSummary}\nPrêmios e vagas podem ser definidos no rascunho.`,
        rows,
    );
}

export function beginPreseason(i: Interaction, season: string, channelId: string) {
    for (const [key, session] of preseasonSessions) if (session.expires <= Date.now()) preseasonSessions.delete(key);
    while (preseasonSessions.size >= 200) preseasonSessions.delete(preseasonSessions.keys().next().value!);
    const id = randomUUID();
    const session: PreseasonSession = {
        owner: i.user.id,
        guildId: i.guildId!,
        season,
        channelId,
        expires: Date.now() + 10 * 60_000,
        stage: "clubs",
        setup: { removed: [] },
    };
    preseasonSessions.set(id, session);
    return preseasonScreen(id, session);
}

async function handlePreseason(client: DreemyClient, i: ButtonInteraction | StringSelectMenuInteraction, op: string, id: string) {
    const session = preseasonSessions.get(id);
    if (!session || session.expires <= Date.now() || session.owner !== i.user.id || session.guildId !== i.guildId) {
        await i.reply({
            content: "Abra Criar competição no /admin para iniciar sua própria pré-temporada.",
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    await i.deferUpdate();
    if (preseasonSessions.get(id) !== session) return;
    const values = i.isStringSelectMenu() ? i.values : [];
    const selected = values[0];
    if (session.stage === "clubs") {
        if (op === "pre-clubs") {
            preseasonClubs(values);
            session.setup = { removed: values };
        }
        if (op === "pre-format" && (selected === "league" || selected === "knockout" || selected === "groups")) {
            session.format = selected;
            session.setup = { removed: session.setup.removed };
        }
        const clubs = preseasonClubs(session.setup.removed);
        const group = preseasonGroupOptions(clubs.length)[0];
        if (session.format === "groups" && !group) {
            const screen = preseasonScreen(id, session);
            await i.editReply({
                ...screen,
                content: "Esse total não permite grupos de mesmo tamanho com pelo menos dois clubes. Ajuste os clubes ou mude o formato.",
            });
            return;
        }
        if (op === "pre-rules" && session.format && clubs.length >= 2) {
            session.stage = "rules";
            if (session.format === "groups" && group && !session.setup.groups) Object.assign(session.setup, group);
        }
    } else {
        if (op === "pre-back") session.stage = "clubs";
        if (op === "pre-turns" && (selected === "1" || selected === "2")) session.setup.turns = selected === "1" ? 1 : 2;
        if (op === "pre-legs" && (selected === "1" || selected === "2")) session.setup.legs = selected === "1" ? 1 : 2;
        if (op === "pre-groups") {
            const choice = preseasonGroupOptions(preseasonClubs(session.setup.removed).length).find(
                (option) => `${option.groups}-${option.advancePerGroup}` === selected,
            );
            if (choice) Object.assign(session.setup, choice);
        }
        if (op === "pre-save" && session.format) {
            validatePreseason(session.format, session.setup);
            preseasonSessions.delete(id);
            let e;
            try {
                await validateCompetitionChannel(client, session.channelId, session.guildId);
                const data = competitionTemplateData("preseason", session.season, session.channelId);
                e = await createEdition(client.prisma, actor(i), { ...data, format: session.format, preseason: session.setup });
            } catch (error) {
                preseasonSessions.set(id, session);
                await i.editReply({ ...preseasonScreen(id, session), content: competitionError(error) });
                return;
            }
            await i.editReply(await renderWizard(client, actor(i), e.uuid));
            return;
        }
    }
    await i.editReply(preseasonScreen(id, session));
}

export async function handleCompetitionWizard(client: DreemyClient, i: Interaction) {
    try {
        if (!i.guildId || !isAdminInteraction(i) || (await isUserBlacklisted(client, i.user.id)))
            throw new Error("Acesso exclusivo da staff autorizada neste servidor.");
        const [op, id = "-", arg = "-", hash = "-"] = i.customId.slice(WIZARD_PREFIX.length).split(":");
        if (op.startsWith("pre-") && !i.isModalSubmit()) {
            await handlePreseason(client, i, op, id);
            return;
        }
        if (op === "create" && !i.isModalSubmit()) {
            await i.showModal(competitionCreateModal(custom("create")));
            return;
        }
        const selected = i.isStringSelectMenu() ? i.values[0] : undefined;
        const modalOps = ["strength", "rules", "zone", "prize", "simulate", "result", "lineup"];
        if (!i.isModalSubmit() && modalOps.includes(op)) {
            const d = await wizardData(client.prisma, actor(i), id);
            if (d.fingerprint !== hash) throw new Error("O campeonato mudou. Atualize a tela antes de editar.");
            const c = configOf(d.edition.config);
            if (op === "strength")
                await i.showModal(
                    modal(
                        "strength",
                        d,
                        "Força do clube",
                        [
                            dropdown(
                                "forca",
                                "Constante da edição",
                                [0, 1, 2, 3, 4, 5].map((n) => ({ label: String(n), value: String(n) })),
                            ),
                        ],
                        selected!,
                    ),
                );
            if (op === "rules")
                await i.showModal(
                    modal("rules", d, "Regras da liga", [
                        dropdown("turnos", "Turnos", [
                            { label: "Turno e returno", value: "2" },
                            { label: "Turno único", value: "1" },
                        ]),
                        dropdown("desempates", "Critérios após os pontos", [
                            { label: "Vitórias → saldo → gols", value: "won,gd,gf" },
                            { label: "Saldo → gols → vitórias", value: "gd,gf,won" },
                        ]),
                    ]),
                );
            if (op === "zone")
                await i.showModal(
                    modal("zone", d, "Faixa de classificação", [
                        text("posicoes", "Posições (ex.: 1-4)"),
                        text("nome", "Nome da faixa"),
                        dropdown("tipo", "Tipo de destino", [
                            { label: "Outra competição", value: "competition" },
                            { label: "Divisão", value: "division" },
                        ]),
                        text("destino", "Nome do destino"),
                        text("cor", "Cor #RRGGBB", "#C89B3C"),
                    ]),
                );
            if (op === "prize")
                await i.showModal(
                    modal("prize", d, "Premiação por posição", [
                        dropdown(
                            "posicao",
                            "Posição",
                            d.teams.map((_t, n) => ({ label: `${n + 1}º`, value: String(n + 1) })),
                        ),
                        text("transferencia", "Transferências · R$ (inteiros)", "0"),
                        text("salario", "Bônus próximo teto · R$/semana", "0"),
                    ]),
                );
            if (op === "simulate")
                await i.showModal(modal("simulate", d, "Motivo da simulação", [text("motivo", "Motivo (histórico da staff)")], arg));
            if (op === "result")
                await i.showModal(
                    modal(
                        "result",
                        d,
                        d.edition.prizesPaidAt ? "Revisão excepcional" : "Resultado administrativo",
                        [
                            text("casa", "Gols do mandante"),
                            text("fora", "Gols do visitante"),
                            dropdown("tipo", "Tipo de resultado", [
                                { label: "Placar normal", value: "normal" },
                                { label: "W.O. (3–0 ou 0–3)", value: "wo" },
                            ]),
                            text("motivo", "Motivo (histórico da staff)"),
                        ],
                        arg,
                    ),
                );
            if (op === "lineup")
                await i.showModal(
                    modal(
                        "lineup",
                        d,
                        "Escalação pela staff",
                        [
                            dropdown("lado", "Clube", [
                                { label: d.teams.find((t) => t.uuid === d.games.find((g) => g.uuid === arg)?.homeId)!.name, value: "home" },
                                { label: d.teams.find((t) => t.uuid === d.games.find((g) => g.uuid === arg)?.awayId)!.name, value: "away" },
                            ]),
                            new LabelBuilder()
                                .setLabel("Jogadores do clube (1 a 7)")
                                .setUserSelectMenuComponent(
                                    new UserSelectMenuBuilder().setCustomId("jogadores").setMinValues(1).setMaxValues(7).setRequired(true),
                                ),
                        ],
                        arg,
                    ),
                );
            void c;
            return;
        }
        if (i.isModalSubmit()) await i.deferReply({ flags: MessageFlags.Ephemeral });
        else await i.deferUpdate();
        if (op === "create" && i.isModalSubmit()) {
            const v = competitionCreateValues(i),
                data = competitionTemplateData(v.modelo, v.temporada, v.canal);
            await validateCompetitionChannel(client, data.channelId, i.guildId!);
            if (data.preset === "preseason") {
                await i.editReply(beginPreseason(i, data.season, data.channelId));
                return;
            }
            const e = await createEdition(client.prisma, actor(i), data);
            await i.editReply(await renderWizard(client, actor(i), e.uuid));
            return;
        }
        if (op === "list") {
            await i.editReply(await wizardHome(client, i.guildId!, Number(arg) || 0));
            return;
        }
        if (op === "confirm") {
            const editionId = await confirmWizardAction(client.prisma, actor(i), id);
            await i.editReply(await renderWizard(client, actor(i), editionId));
            return;
        }
        if (op === "edition" || op === "view" || op === "step") {
            await i.editReply(
                await renderWizard(client, actor(i), op === "edition" ? selected! : id, op === "step" ? selected : undefined),
            );
            return;
        }
        if (op === "history") {
            const d = await wizardData(client.prisma, actor(i), id);
            const page = Math.max(0, Number(arg) || 0);
            const records = await client.prisma.dreemyeconomy_ledger.findMany({
                where: {
                    OR: [{ account: `competition:${id}` }, { details: { path: ["editionId"], equals: id } }],
                    kind: {
                        in: [
                            "competition.setup",
                            "competition.wizard.used",
                            "competition.lineup.staff",
                            "competition.result.staff",
                            "competition.close",
                            "competition.final.order",
                            "competition.prize",
                            "competition.prize.reconcile",
                            "competition.salary.reconcile",
                            "salary.award.activate",
                            "salary.award.expire",
                        ],
                    },
                },
                orderBy: [{ createdAt: "desc" }, { uuid: "desc" }],
                skip: page * 15,
                take: 16,
            });
            const actionNames: Record<string, string> = {
                adopt: "Ativou o gerenciamento",
                publish: "Publicou a competição",
                open: "Liberou rodada",
                finish: "Concluiu rodada",
                simulate: "Simulou partida",
                batch: "Simulou confrontos entre bots",
                result: "Registrou/corrigiu resultado",
                close: "Encerrou campeonato",
                reconcile: "Conciliou diferenças de premiação",
            };
            const lines = records.slice(0, 15).map((record) => {
                const details = record.details as {
                    step?: string;
                    confirm?: boolean;
                    reason?: string;
                    fixtureId?: string;
                    revision?: number;
                    action?: { type?: string; reason?: string; fixtureId?: string; result?: { homeGoals: number; awayGoals: number } };
                };
                const a = details.action,
                    fixture = a?.fixtureId ?? details.fixtureId;
                const title = a?.type
                    ? (actionNames[a.type] ?? "Operação administrativa")
                    : details.step
                      ? `${details.confirm ? "Confirmou" : "Ajustou"} etapa ${details.step}`
                      : record.kind.includes("salary")
                        ? "Bônus salarial"
                        : record.kind.includes("prize")
                          ? "Premiação"
                          : record.kind.includes("lineup")
                            ? "Confirmou escalação pela staff"
                            : record.kind.includes("result")
                              ? "Resultado administrativo"
                              : "Atualizou competição";
                return `**${title}** · <t:${Math.floor(record.createdAt.getTime() / 1000)}:f> · <@${record.actorId ?? "staff"}>${fixture ? `\n${gameName(d, fixture)}` : ""}${a?.result ? ` · ${a.result.homeGoals}–${a.result.awayGoals}` : ""}${details.revision ? ` · revisão ${details.revision}` : ""}${a?.reason || details.reason ? `\nMotivo: ${a?.reason ?? details.reason}` : ""}${record.kind.includes("prize") || record.kind.includes("salary") ? `\nValor: R$${record.amount}` : ""}`;
            });
            await i.editReply(
                payload("Histórico da staff", lines.join("\n\n") || "Nenhuma ação registrada.", [
                    buttons(
                        btn("history", "Anterior", id, String(Math.max(0, page - 1))).setDisabled(page === 0),
                        btn("history", "Próxima", id, String(page + 1)).setDisabled(records.length < 16),
                        btn("view", "Voltar", id),
                    ),
                ]),
            );
            return;
        }
        if (op === "games") {
            await i.editReply(await showGames(client, actor(i), id, Number(arg) || 0));
            return;
        }
        if (op === "game") {
            await i.editReply(await showGame(client, actor(i), id, selected!));
            return;
        }
        if (op === "prepare") {
            await confirmation(client, i, id, hash, { type: arg } as WizardAction);
            return;
        }
        if (op === "stepdone" || op === "empty" || op === "removezone" || op === "removeprize") {
            const d = await wizardData(client.prisma, actor(i), id),
                c = configOf(d.edition.config);
            const step = (op === "removezone" ? "vagas" : op === "removeprize" ? "premios" : arg) as SetupStep;
            const patch =
                op === "empty"
                    ? step === "vagas"
                        ? { zones: [] }
                        : { prizes: [] }
                    : op === "removezone"
                      ? { zones: c.zones.filter((z) => z.id !== selected) }
                      : op === "removeprize"
                        ? { prizes: c.prizes.filter((p) => p.position !== Number(selected)) }
                        : undefined;
            if ((op === "stepdone" && step === "vagas" && !c.zones.length) || (op === "stepdone" && step === "premios" && !c.prizes.length))
                throw new Error("Escolha explicitamente Sem vagas ou Sem premiação para continuar.");
            await saveSetup(client.prisma, actor(i), id, hash, step, patch, undefined, op === "stepdone" || op === "empty");
            await i.editReply(await renderWizard(client, actor(i), id, op.startsWith("remove") ? step : undefined));
            return;
        }
        if (op === "ties" || op === "tieadd" || op === "tieclear") {
            if (op === "tieadd" || op === "tieclear")
                await setFinalOrder(client.prisma, actor(i), id, hash, op === "tieadd" ? selected : undefined);
            const d = await wizardData(client.prisma, actor(i), id),
                order = d.workflow.finalOrder ?? [];
            const rows = standings(d.teams, d.games, configOf(d.edition.config));
            const pending = rows.filter((r) => r.unresolved && !order.includes(r.team.uuid));
            const controls: Row[] = pending.length
                ? [
                      menu(
                          "tieadd",
                          "Próximo clube entre os empatados",
                          pending.map((r) => ({ label: `${r.team.name} · ${r.pts} pts`, value: r.team.uuid })),
                          id,
                          "-",
                          d.fingerprint,
                      ),
                  ]
                : [];
            controls.push(buttons(btn("tieclear", "Refazer ordem", id, "-", d.fingerprint), btn("view", "Voltar", id)));
            await i.editReply(
                payload(
                    "Igualdade após todos os critérios",
                    `Pontos → ${(configOf(d.edition.config).tieCriteria ?? ["won", "gd", "gf"]).join(" → ")}\nEscolha os clubes ainda empatados na ordem desejada. Cada escolha é salva.\n\n${order.map((teamId, n) => `${n + 1}. ${d.teams.find((t) => t.uuid === teamId)?.name}`).join("\n") || "Nenhuma escolha."}\n${pending.length ? "Ainda há igualdade a resolver." : "Igualdades resolvidas; volte para conferir o encerramento."}`,
                    controls,
                ),
            );
            return;
        }
        if (i.isModalSubmit()) {
            const get = (key: string) => i.fields.getTextInputValue(key).trim();
            const pick = (key: string) => i.fields.getStringSelectValues(key)[0];
            if (op === "strength")
                await saveSetup(client.prisma, actor(i), id, hash, "clubes", undefined, { id: arg, value: Number(pick("forca")) });
            if (op === "rules")
                await saveSetup(client.prisma, actor(i), id, hash, "regras", {
                    turns: Number(pick("turnos")) as 1 | 2,
                    tieCriteria: pick("desempates").split(",") as ("won" | "gd" | "gf")[],
                });
            if (op === "zone" || op === "prize") {
                const d = await wizardData(client.prisma, actor(i), id),
                    c = configOf(d.edition.config);
                if (op === "zone") {
                    const match = /^(\d+)-(\d+)$/.exec(get("posicoes"));
                    if (!match) throw new Error("Posições: use início-fim, por exemplo 1-4.");
                    const z: Zone = {
                        id: `faixa-${match[1]}`,
                        from: Number(match[1]),
                        to: Number(match[2]),
                        name: get("nome"),
                        color: get("cor"),
                        destination: { kind: pick("tipo") as "competition" | "division", name: get("destino") },
                    };
                    await saveSetup(client.prisma, actor(i), id, hash, "vagas", {
                        zones: [...c.zones.filter((old) => old.id !== z.id), z].sort((a, b) => a.from - b.from),
                    });
                } else {
                    const p = { position: Number(pick("posicao")), amount: money(get("transferencia")), salary: money(get("salario")) };
                    await saveSetup(client.prisma, actor(i), id, hash, "premios", {
                        prizes: [...c.prizes.filter((old) => old.position !== p.position), p].sort((a, b) => a.position - b.position),
                    });
                }
            }
            if (op === "simulate" || op === "result") {
                const d = await wizardData(client.prisma, actor(i), id),
                    f = d.games.find((g) => g.uuid === arg);
                if (!f) throw new Error("Jogo não encontrado.");
                const base = { fixtureId: arg, reason: get("motivo"), interrupt: f.status === "live" };
                const action: WizardAction =
                    op === "simulate"
                        ? { type: "simulate", ...base }
                        : {
                              type: "result",
                              ...base,
                              special: Boolean(d.edition.prizesPaidAt),
                              result: {
                                  homeGoals: Number(money(get("casa"))),
                                  awayGoals: Number(money(get("fora"))),
                                  wo: pick("tipo") === "wo",
                              },
                          };
                await confirmation(client, i, id, hash, action);
                return;
            }
            if (op === "lineup") {
                const d = await wizardData(client.prisma, actor(i), id);
                if (d.fingerprint !== hash) throw new Error("O jogo mudou; confira a escalação novamente.");
                const side = pick("lado");
                if (!["home", "away"].includes(side)) throw new Error("Escolha o clube.");
                const players = [...i.fields.getSelectedUsers("jogadores", true).keys()];
                const message = await setLineup(client.prisma, i.guildId!, i.user.id, arg, players, true, {
                    staff: true,
                    side: side as "home" | "away",
                });
                await i.editReply(payload("Escalação confirmada pela staff", message, [buttons(btn("view", "Voltar ao campeonato", id))]));
                return;
            }
            await i.editReply(
                await renderWizard(
                    client,
                    actor(i),
                    id,
                    op === "strength"
                        ? "clubes"
                        : op === "rules"
                          ? "regras"
                          : op === "zone"
                            ? "vagas"
                            : op === "prize"
                              ? "premios"
                              : undefined,
                ),
            );
            return;
        }
        throw new Error("Abra o gerenciamento pelo /admin para continuar.");
    } catch (error) {
        const message = competitionError(error);
        if (i.deferred || i.replied)
            await i.editReply({ content: message, embeds: [], components: [buttons(btn("list", "Voltar às competições"))] });
        else await i.reply({ content: message, flags: MessageFlags.Ephemeral });
    }
}
