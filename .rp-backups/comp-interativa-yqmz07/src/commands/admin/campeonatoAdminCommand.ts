import { competitionAutocomplete } from "../../competitions/autocomplete";
import { validateCompetitionChannel } from "../../competitions/channels";
import {
    ChannelType,
    type AutocompleteInteraction,
    ChatInputCommandInteraction,
    MessageFlags,
    PermissionFlagsBits,
    type SlashCommandSubcommandBuilder,
} from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { isAdminInteraction } from "../../security/authorization";
import {
    DEFAULT_CONFIG,
    competitionError,
    formatLabel,
    type CompetitionFormat,
    type Destination,
    type StaffActor,
    type Zone,
} from "../../competitions/config";
import {
    addParticipant,
    bindEntitlement,
    cancelLater,
    closeEdition,
    configure,
    confirmZones,
    createEdition,
    nextPhase,
    preview,
    publish,
    registerNpc,
    removeParticipant,
    reviewEntitlement,
    restartFixture,
    scheduleDate,
    snapshot,
} from "../../competitions/service";
import { adjustPrize, staffResult } from "../../competitions/settlement";
import { tablePayload } from "../../competitions/ui";
const string = (s: SlashCommandSubcommandBuilder, name: string, description: string, required = true) =>
    s.addStringOption((o) =>
        o
            .setName(name)
            .setDescription(description)
            .setRequired(required)
            .setAutocomplete(["id", "jogo", "equipe", "participante", "faixa", "vaga", "destino", "clube"].includes(name)),
    );
const id = (s: SlashCommandSubcommandBuilder) => string(s, "id", "ID da competição");
const confirm = (s: SlashCommandSubcommandBuilder) =>
    s.addBooleanOption((o) =>
        o.setName("confirmar").setDescription("Confirma explicitamente a ação e suas consequências").setRequired(true),
    );
async function details(i: CompetitionAdminInteraction, text: string, followUp = false) {
    const chunks: string[] = [];
    let chunk = "";
    for (const line of text.split("\n")) {
        if (chunk.length + line.length + 1 > 1850) {
            chunks.push(chunk);
            chunk = "";
        }
        chunk += `${chunk ? "\n" : ""}${line.slice(0, 1850)}`;
    }
    if (chunk) chunks.push(chunk);
    for (let n = 0; n < chunks.length; n++) {
        if (!followUp && n === 0) await i.editReply(chunks[n]);
        else await i.followUp({ content: chunks[n], flags: MessageFlags.Ephemeral });
    }
}
export default class extends Command {
    constructor() {
        super("campeonato-admin", "Configurar e administrar competições.", [PermissionFlagsBits.Administrator]);
    }
    buildCommand() {
        this.guildOnly()
            .addSubcommand((s) =>
                s
                    .setName("criar")
                    .setDescription("Criar rascunho de competição")
                    .addStringOption((o) => o.setName("nome").setDescription("Título da competição").setRequired(true))
                    .addStringOption((o) => o.setName("temporada").setDescription("Edição/temporada").setRequired(true))
                    .addStringOption((o) =>
                        o
                            .setName("formato")
                            .setDescription("Formato")
                            .setRequired(true)
                            .addChoices(
                                { name: "Brasileirão (20 clubes)", value: "brasileirao" },
                                { name: "Liga", value: "league" },
                                { name: "Mata-mata", value: "knockout" },
                                { name: "Grupos e mata-mata", value: "groups" },
                            ),
                    )
                    .addChannelOption((o) =>
                        o
                            .setName("canal")
                            .setDescription("Calendário, resultados e tabela")
                            .setRequired(true)
                            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
                    )
                    .addChannelOption((o) =>
                        o
                            .setName("negociacoes")
                            .setDescription("Canal para avisos de negociação sem valores privados")
                            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
                    ),
            )
            .addSubcommand((s) =>
                string(
                    string(
                        s.setName("npc-cadastrar").setDescription("Cadastrar clube estrangeiro NPC, sem orçamento"),
                        "nome",
                        "Nome do clube",
                    ),
                    "escudo",
                    "URL https do escudo",
                ),
            )
            .addSubcommand((s) => s.setName("npcs").setDescription("Listar IDs dos clubes NPC cadastrados"))
            .addSubcommand((s) =>
                string(id(s.setName("participante").setDescription("Adicionar clube ao rascunho")), "equipe", "Nome brasileiro ou npc:<ID>")
                    .addIntegerOption((o) =>
                        o
                            .setName("forca")
                            .setDescription("Força de todos os NPC do clube nesta edição")
                            .setRequired(true)
                            .setMinValue(0)
                            .setMaxValue(5),
                    )
                    .addStringOption((o) => o.setName("escudo").setDescription("URL https de escudo personalizado")),
            )
            .addSubcommand((s) =>
                string(id(s.setName("remover").setDescription("Remover participante do rascunho")), "participante", "ID do participante"),
            )
            .addSubcommand((s) =>
                id(s.setName("regras").setDescription("Definir regras antes da publicação"))
                    .addIntegerOption((o) => o.setName("turnos").setDescription("Liga/grupos: 1 ou 2").setMinValue(1).setMaxValue(2))
                    .addIntegerOption((o) =>
                        o.setName("pernas").setDescription("Mata-mata: jogo único (1) ou ida/volta (2)").setMinValue(1).setMaxValue(2),
                    )
                    .addBooleanOption((o) => o.setName("prorrogacao").setDescription("Empate decisivo tem prorrogação antes dos pênaltis"))
                    .addIntegerOption((o) => o.setName("grupos").setDescription("Quantidade de grupos").setMinValue(1).setMaxValue(10))
                    .addIntegerOption((o) =>
                        o
                            .setName("vagas")
                            .setDescription("Avançam por grupo quando não há faixa ligada à próxima fase")
                            .setMinValue(1)
                            .setMaxValue(10),
                    ),
            )
            .addSubcommand((s) =>
                string(
                    string(
                        id(s.setName("faixa").setDescription("Criar/editar faixa, cores, posições e destino")),
                        "faixa",
                        "Identificador único da faixa",
                    ),
                    "nome",
                    "Título da faixa",
                )
                    .addStringOption((o) => o.setName("cor").setDescription("Cor #RRGGBB").setRequired(true))
                    .addIntegerOption((o) =>
                        o.setName("inicio").setDescription("Primeira posição").setRequired(true).setMinValue(1).setMaxValue(20),
                    )
                    .addIntegerOption((o) =>
                        o.setName("fim").setDescription("Última posição").setRequired(true).setMinValue(1).setMaxValue(20),
                    )
                    .addStringOption((o) => o.setName("destino").setDescription("Nome do destino; vazio deixa apenas visual"))
                    .addStringOption((o) =>
                        o
                            .setName("tipo")
                            .setDescription("Função do destino")
                            .addChoices(
                                { name: "Outra competição", value: "competition" },
                                { name: "Rebaixamento/divisão", value: "division" },
                                { name: "Próxima fase interna", value: "phase" },
                            ),
                    )
                    .addStringOption((o) => o.setName("edicao-destino").setDescription("ID da edição de destino (opcional)"))
                    .addIntegerOption((o) =>
                        o
                            .setName("fase-destino")
                            .setDescription("Fase de entrada na edição destino: 0=início, 1=após fase inicial")
                            .setMinValue(0)
                            .setMaxValue(1),
                    )
                    .addBooleanOption((o) => o.setName("sem-destino").setDescription("Remover o destino e deixar a faixa somente visual"))
                    .addBooleanOption((o) => o.setName("confirmar").setDescription("Confirmar mudança de vagas já publicadas"))
                    .addStringOption((o) => o.setName("motivo").setDescription("Obrigatório para mudar vagas durante a competição")),
            )
            .addSubcommand((s) =>
                string(
                    id(s.setName("faixa-remover").setDescription("Remover faixa antes da próxima fase")),
                    "faixa",
                    "Identificador da faixa",
                )
                    .addBooleanOption((o) => o.setName("confirmar").setDescription("Confirmar remoção de vagas já publicadas"))
                    .addStringOption((o) => o.setName("motivo").setDescription("Motivo quando edição já publicada")),
            )
            .addSubcommand((s) =>
                id(s.setName("premio").setDescription("Definir prêmio por colocação no rascunho"))
                    .addIntegerOption((o) =>
                        o.setName("posicao").setDescription("Colocação premiada").setRequired(true).setMinValue(1).setMaxValue(20),
                    )
                    .addStringOption((o) => o.setName("valor").setDescription("Valor em reais inteiros").setRequired(true)),
            )
            .addSubcommand((s) =>
                string(
                    id(s.setName("desempate").setDescription("Confirmar ordem em igualdade de todos os critérios")),
                    "ordem",
                    "IDs dos participantes separados por vírgula",
                ),
            )
            .addSubcommand((s) => id(s.setName("previa").setDescription("Gerar/conferir sorteio, regras e tabela antes de publicar")))
            .addSubcommand((s) => confirm(id(s.setName("publicar").setDescription("Publicar edição após conferir a prévia"))))
            .addSubcommand((s) =>
                string(
                    string(s.setName("agendar").setDescription("Definir data/hora do jogo"), "jogo", "ID do jogo"),
                    "data",
                    "Data ISO com fuso, ex.: 2026-10-20T20:00:00-03:00",
                ),
            )
            .addSubcommand((s) =>
                string(
                    string(s.setName("resultado").setDescription("Resultado NPC, W.O. ou correção auditada"), "jogo", "ID do jogo"),
                    "motivo",
                    "Descrição/motivo da ação",
                )
                    .addIntegerOption((o) => o.setName("casa").setDescription("Gols casa").setRequired(true).setMinValue(0).setMaxValue(99))
                    .addIntegerOption((o) => o.setName("fora").setDescription("Gols fora").setRequired(true).setMinValue(0).setMaxValue(99))
                    .addBooleanOption((o) => o.setName("confirmar").setDescription("Confirma resultado/correção").setRequired(true))
                    .addIntegerOption((o) => o.setName("penaltis-casa").setDescription("Pênaltis casa").setMinValue(0).setMaxValue(999))
                    .addIntegerOption((o) => o.setName("penaltis-fora").setDescription("Pênaltis fora").setMinValue(0).setMaxValue(999))
                    .addBooleanOption((o) => o.setName("wo").setDescription("W.O. 3–0, sem XP/lesão"))
                    .addBooleanOption((o) =>
                        o.setName("especial").setDescription("Correção após encerramento; não repete nem estorna prêmios"),
                    ),
            )
            .addSubcommand((s) =>
                id(s.setName("fase-previa").setDescription("Conferir classificados e próxima fase")).addBooleanOption((o) =>
                    o.setName("permitir-revanche").setDescription("Aceitar revanche de grupo se cruzamento normal for impossível"),
                ),
            )
            .addSubcommand((s) =>
                confirm(id(s.setName("fase-abrir").setDescription("Confirmar abertura da próxima fase"))).addBooleanOption((o) =>
                    o.setName("permitir-revanche").setDescription("Confirma exceção: aceitar revanche de grupo"),
                ),
            )
            .addSubcommand((s) => id(s.setName("encerrar-previa").setDescription("Conferir campeão, prêmios e destinos")))
            .addSubcommand((s) => confirm(id(s.setName("encerrar").setDescription("Encerrar, pagar prêmios uma vez e registrar destinos"))))
            .addSubcommand((s) =>
                string(
                    string(
                        s.setName("vincular-vaga").setDescription("Aplicar vaga conquistada ao rascunho de destino"),
                        "vaga",
                        "ID da vaga",
                    ),
                    "destino",
                    "ID da edição de destino",
                ).addStringOption((o) => o.setName("fase").setDescription("Fase de entrada: 0=início, 1=após a fase inicial")),
            )
            .addSubcommand((s) =>
                string(
                    id(s.setName("cancelar-fases").setDescription("Cancelar fases posteriores antes de corrigir resultados")),
                    "motivo",
                    "Motivo e consequências confirmadas",
                )
                    .addIntegerOption((o) =>
                        o.setName("fase").setDescription("Índice da fase a preservar, começando em 0").setRequired(true).setMinValue(0),
                    )
                    .addBooleanOption((o) =>
                        o.setName("confirmar").setDescription("Cancelar explicitamente jogos posteriores").setRequired(true),
                    ),
            )
            .addSubcommand((s) =>
                confirm(
                    string(
                        string(s.setName("vaga-revisar").setDescription("Revisar vaga após correção de resultados"), "vaga", "ID da vaga"),
                        "motivo",
                        "Motivo da revisão",
                    ).addBooleanOption((o) =>
                        o
                            .setName("manter")
                            .setDescription("Manter a vaga; false cancela a vaga e remove do destino em rascunho")
                            .setRequired(true),
                    ),
                ),
            )
            .addSubcommand((s) =>
                confirm(
                    string(
                        string(
                            s
                                .setName("reiniciar-jogo")
                                .setDescription("Cancelar e reabrir jogo preservando histórico e efeitos já concedidos"),
                            "jogo",
                            "ID do jogo",
                        ),
                        "motivo",
                        "Motivo da repetição/cancelamento",
                    ),
                ),
            )
            .addSubcommand((s) =>
                confirm(
                    string(
                        string(
                            string(
                                string(
                                    id(s.setName("ajuste-premio").setDescription("Ajuste financeiro especial após premiação")),
                                    "clube",
                                    "Nome do clube brasileiro",
                                ),
                                "valor",
                                "Valor assinado em reais, ex.: -10000",
                            ),
                            "motivo",
                            "Motivo do ajuste",
                        ),
                        "referencia",
                        "Referência única para impedir ajuste duplicado",
                    ),
                ),
            );
    }
    override async handleAutocomplete(client: DreemyClient, i: AutocompleteInteraction) {
        await competitionAutocomplete(client, i, true);
    }
    async handleExecution(client: DreemyClient, i: ChatInputCommandInteraction) {
        return executeCompetitionAdmin(client, i);
    }
}

export type CompetitionAdminInteraction = Pick<
    ChatInputCommandInteraction,
    "user" | "guildId" | "memberPermissions" | "deferReply" | "editReply" | "followUp"
> & {
    options: {
        getSubcommand(): string;
        getString(key: string, required: true): string;
        getString(key: string, required?: boolean): string | null;
        getInteger(key: string, required: true): number;
        getInteger(key: string, required?: boolean): number | null;
        getBoolean(key: string, required: true): boolean;
        getBoolean(key: string, required?: boolean): boolean | null;
        getChannel(key: string, required: true): { id: string };
        getChannel(key: string, required?: false): { id: string } | null;
    };
};

export async function executeCompetitionAdmin(client: DreemyClient, i: CompetitionAdminInteraction) {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    try {
        const actor: StaffActor = { id: i.user.id, guildId: i.guildId!, staff: isAdminInteraction(i) };
        if (!actor.staff) throw new Error("Somente staff autorizada neste servidor.");
        const sub = i.options.getSubcommand(),
            str = (key: string, required = true) => i.options.getString(key, required) ?? "",
            idValue = str("id", false);
        const confirmed = () => {
            if (i.options.getBoolean("confirmar") !== true) throw new Error("Use confirmar:true após conferir a prévia/consequências.");
        };
        if (sub === "criar") {
            await validateCompetitionChannel(client, i.options.getChannel("canal", true).id, actor.guildId);
            const negotiations = i.options.getChannel("negociacoes");
            if (negotiations) await validateCompetitionChannel(client, negotiations.id, actor.guildId);
            const e = await createEdition(client.prisma, actor, {
                name: str("nome"),
                season: str("temporada"),
                format: str("formato") === "brasileirao" ? "league" : (str("formato") as CompetitionFormat),
                preset: str("formato") === "brasileirao" ? "brasileirao" : undefined,
                channelId: i.options.getChannel("canal", true).id,
                negotiationChannelId: i.options.getChannel("negociacoes")?.id,
            });
            return i.editReply(
                `Rascunho criado: \`${e.uuid}\`. ${str("formato") === "brasileirao" ? "Brasileirão com os 20 clubes e suas forças preenchidos, em turno e returno. Confira em /campeonato-admin previa; ajuste regras, forças, faixas e prêmios antes de publicar." : "Adicione participantes, regras, faixas e prêmios; abra a prévia antes de publicar."}`,
            );
        }
        if (sub === "npc-cadastrar") {
            const npc = await registerNpc(client.prisma, actor, str("nome"), str("escudo"));
            return i.editReply(`NPC cadastrado, sem orçamento: **${npc.name}** · \`npc:${npc.uuid}\`.`);
        }
        if (sub === "npcs") {
            const npcs = await client.prisma.dreemycompetitions_npcs.findMany({ take: 30, orderBy: { name: "asc" } });
            return i.editReply(
                npcs
                    .map((n) => `${n.name} · \`npc:${n.uuid}\``)
                    .join("\n")
                    .slice(0, 1900) || "Nenhum NPC cadastrado.",
            );
        }
        if (sub === "participante") {
            const t = await addParticipant(
                client.prisma,
                actor,
                idValue,
                str("equipe"),
                i.options.getInteger("forca", true),
                str("escudo", false) || undefined,
            );
            return i.editReply(`**${t.name}** adicionado · ID \`${t.uuid}\` · NPC força ${t.npcConst}.`);
        }
        if (sub === "remover") {
            await removeParticipant(client.prisma, actor, idValue, str("participante"));
            return i.editReply("Participante removido; abra uma nova prévia.");
        }
        if (sub === "regras") {
            const patch: Partial<typeof DEFAULT_CONFIG> = {};
            for (const [option, key] of [
                ["turnos", "turns"],
                ["pernas", "legs"],
                ["grupos", "groups"],
                ["vagas", "advancePerGroup"],
            ] as const) {
                const v = i.options.getInteger(option);
                if (v !== null) (patch as Record<string, unknown>)[key] = v;
            }
            const extra = i.options.getBoolean("prorrogacao");
            if (extra !== null) patch.extraTime = extra;
            await configure(client.prisma, actor, idValue, patch);
            return i.editReply("Regras atualizadas no rascunho. Confira /campeonato-admin previa.");
        }
        if (sub === "faixa" || sub === "faixa-remover") {
            const data = await snapshot(client.prisma, idValue, actor.guildId),
                zoneId = str("faixa"),
                zones = data.config.zones.filter((z) => z.id !== zoneId);
            if (sub === "faixa") {
                const old = data.config.zones.find((z) => z.id === zoneId)?.destination;
                const dest = str("destino", false),
                    kind = str("tipo", false) || old?.kind;
                if (dest && !kind) throw new Error("Escolha o tipo do destino.");
                const destination: Destination | undefined = i.options.getBoolean("sem-destino")
                    ? undefined
                    : dest || old
                      ? {
                            name: dest || old!.name,
                            kind: kind as Destination["kind"],
                            editionId: str("edicao-destino", false) || old?.editionId,
                            phase:
                                i.options.getInteger("fase-destino") === null ? old?.phase : String(i.options.getInteger("fase-destino")),
                        }
                      : undefined;
                const z: Zone = {
                    id: zoneId,
                    name: str("nome"),
                    color: str("cor"),
                    from: i.options.getInteger("inicio", true),
                    to: i.options.getInteger("fim", true),
                    ...(destination ? { destination } : {}),
                };
                zones.push(z);
            }
            zones.sort((a, b) => a.from - b.from);
            if (data.edition.status !== "draft" && i.options.getBoolean("confirmar"))
                await confirmZones(client.prisma, actor, idValue, zones, str("motivo", false));
            else await configure(client.prisma, actor, idValue, { zones });
            return i.editReply("Faixas atualizadas. A tabela e a legenda usam os nomes/cores definidos.");
        }
        if (sub === "premio") {
            const data = await snapshot(client.prisma, idValue, actor.guildId),
                position = i.options.getInteger("posicao", true);
            await configure(client.prisma, actor, idValue, {
                prizes: [...data.config.prizes.filter((p) => p.position !== position), { position, amount: str("valor") }].sort(
                    (a, b) => a.position - b.position,
                ),
            });
            return i.editReply("Prêmio configurado. Confira o total antes de publicar/encerrar.");
        }
        if (sub === "desempate") {
            const order = str("ordem")
                    .split(/[,\s]+/)
                    .filter(Boolean),
                data = await snapshot(client.prisma, idValue, actor.guildId);
            if (order.some((id) => !data.teams.some((t) => t.uuid === id))) throw new Error("Use IDs dos participantes desta edição.");
            await configure(client.prisma, actor, idValue, { tieBreakOrder: order });
            return i.editReply("Ordem da staff registrada para igualdade de todos os critérios.");
        }
        if (sub === "previa") {
            const data = await preview(client.prisma, actor, idValue);
            await i.editReply(await tablePayload(client, idValue, actor.guildId));
            await details(
                i,
                [
                    `**Regras:** ${formatLabel(data.edition.format)} · turnos ${data.config.turns} · pernas ${data.config.legs} · prorrogação ${data.config.extraTime ? "sim" : "não"}`,
                    `${data.edition.format === "groups" ? `Grupos: ${data.config.groups} · vagas por grupo: ${data.config.advancePerGroup}. ` : ""}Canal: <#${data.edition.channelId}>. Negociações: ${data.edition.negotiationChannelId ? `<#${data.edition.negotiationChannelId}>` : "não configurado"}.`,
                    ...data.teams.map(
                        (t) =>
                            `${t.name}${data.edition.format === "groups" ? ` · grupo ${t.group + 1}` : ""} · ${t.entryStage ? "entrada após fase inicial" : "fase inicial"} · NPC ${t.npcConst} · ID ${t.uuid}`,
                    ),
                    "**Faixas e destinos:**",
                    ...data.config.zones.map(
                        (z) =>
                            `${z.id}: ${z.from}º–${z.to}º · ${z.name} · ${z.color} → ${z.destination ? `${z.destination.name} (${{ competition: "Outra competição", division: "Divisão", phase: "Próxima fase" }[z.destination.kind]}; edição ${z.destination.editionId ?? "pendente"}; fase ${z.destination.phase ?? "0"})` : "somente visual"}`,
                    ),
                    "**Prêmios:**",
                    ...data.config.prizes.map((p) => `${p.position}º: R$ ${p.amount}`),
                    `Total de prêmios previstos: R$ ${data.config.prizes.reduce((sum, p) => sum + BigInt(p.amount), 0n)}.`,
                    `Confrontos disponíveis em /competicao → Calendário. Publicar exige confirmar:true.`,
                ].join("\n"),
                true,
            );
            return;
        }
        if (sub === "publicar") {
            confirmed();
            await publish(client.prisma, actor, idValue);
            return i.editReply("Competição publicada. Avisos e tabela serão enviados ao canal configurado.");
        }
        if (sub === "agendar") {
            await scheduleDate(client.prisma, actor, str("jogo"), new Date(str("data")));
            return i.editReply("Data registrada e aviso programado.");
        }
        if (sub === "resultado") {
            confirmed();
            await staffResult(
                client.prisma,
                actor,
                str("jogo"),
                {
                    homeGoals: i.options.getInteger("casa", true),
                    awayGoals: i.options.getInteger("fora", true),
                    homePenalties: i.options.getInteger("penaltis-casa") ?? undefined,
                    awayPenalties: i.options.getInteger("penaltis-fora") ?? undefined,
                    wo: i.options.getBoolean("wo") ?? false,
                },
                str("motivo"),
                i.options.getBoolean("especial") ?? false,
            );
            return i.editReply("Resultado registrado e tabela será atualizada. Prêmios existentes não foram pagos novamente.");
        }
        if (sub === "fase-previa" || sub === "fase-abrir") {
            if (sub === "fase-abrir") confirmed();
            const schedule = await nextPhase(
                client.prisma,
                actor,
                idValue,
                sub === "fase-abrir",
                i.options.getBoolean("permitir-revanche") ?? false,
            );
            return i.editReply(
                `${sub === "fase-abrir" ? "Fase aberta" : "Prévia da próxima fase"}:\n${schedule.map((f) => `${f.home} × ${f.away}${f.bye ? " · avanço sem jogo" : ""}${f.leg === 2 ? " · volta" : ""}`).join("\n")}`.slice(
                    0,
                    1900,
                ),
            );
        }
        if (sub === "encerrar-previa" || sub === "encerrar") {
            if (sub === "encerrar") confirmed();
            const result = await closeEdition(client.prisma, actor, idValue, sub === "encerrar");
            await details(
                i,
                `${sub === "encerrar" ? "Encerrada" : "Prévia de encerramento"}\n${result.ranking.map((n, i) => `${i + 1}. ${n}`).join("\n")}\nPagamentos anteriores (não repetidos): ${result.previousPayments.map((p) => `${p.account}: R$ ${p.amount}`).join(", ") || "nenhum"}\nPrêmios desta confirmação:\n${result.payments.map((p) => `${p.team}: R$ ${p.amount}${!p.eligible ? " · NPC/sem administrador, sem pagamento" : ""}`).join("\n") || "Nenhum"}\nDestinos:\n${result.destinations.map((d) => `${d.team} → ${d.destination.name}`).join("\n") || "Nenhum"}`,
            );
            return;
        }
        if (sub === "vincular-vaga") {
            await bindEntitlement(client.prisma, actor, str("vaga"), str("destino"), str("fase", false) || undefined);
            return i.editReply("Vaga vinculada ao rascunho de destino; confira a prévia antes de publicar.");
        }
        if (sub === "cancelar-fases") {
            confirmed();
            await cancelLater(client.prisma, actor, idValue, i.options.getInteger("fase", true), str("motivo"));
            return i.editReply("Fases posteriores canceladas explicitamente. Agora corrija os resultados e confira a nova fase.");
        }
        if (sub === "vaga-revisar") {
            confirmed();
            return i.editReply(
                await reviewEntitlement(client.prisma, actor, str("vaga"), i.options.getBoolean("manter", true), str("motivo")),
            );
        }
        if (sub === "reiniciar-jogo") {
            confirmed();
            await restartFixture(client.prisma, actor, str("jogo"), str("motivo"));
            return i.editReply("Jogo reaberto; efeitos anteriores preservados. Confirme novamente as escalações.");
        }
        if (sub === "ajuste-premio") {
            confirmed();
            if (!/^-?\d{1,15}$/.test(str("valor"))) throw new Error("Valor assinado inválido.");
            await adjustPrize(client.prisma, actor, idValue, str("clube"), BigInt(str("valor")), str("motivo"), str("referencia"));
            return i.editReply("Ajuste especial registrado com referência única.");
        }
        throw new Error("Ação desconhecida.");
    } catch (error) {
        return i.editReply({
            content: competitionError(error),
            embeds: [],
            components: [],
        });
    }
}
