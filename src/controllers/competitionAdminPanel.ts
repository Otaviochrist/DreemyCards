import { competitionCreateModal, competitionCreateValues } from "./competitionCreateUi";
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    ModalBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ButtonInteraction,
    type ModalSubmitInteraction,
    type StringSelectMenuInteraction,
} from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../client";
import {
    CompetitionAdminCommand,
    executeCompetitionAdmin,
    type CompetitionAdminInteraction,
} from "../commands/admin/campeonatoAdminCommand";
import { isAdminInteraction, isUserBlacklisted } from "../security/authorization";
import { competitionError, statusLabel } from "../competitions/config";

export const COMPETITION_ADMIN_PREFIX = "admin:competition:";
type Option = {
    name: string;
    description: string;
    type: number;
    required?: boolean;
    min_value?: number;
    max_value?: number;
    choices?: { name: string; value: string | number }[];
};
type Action = { name: string; description: string; options?: Option[] };
const actions = new CompetitionAdminCommand().builder.toJSON().options as Action[];
const labels: Record<string, string> = {
    criar: "Criar competição",
    "npc-cadastrar": "Cadastrar clube NPC",
    npcs: "Listar clubes NPC",
    participante: "Adicionar ou editar participante",
    remover: "Remover participante",
    regras: "Configurar regras",
    faixa: "Criar ou editar faixa e destino",
    "faixa-remover": "Remover faixa",
    premio: "Configurar prêmio",
    desempate: "Definir desempate",
    previa: "Prévia da competição",
    publicar: "Publicar competição",
    agendar: "Agendar jogo",
    resultado: "Registrar ou corrigir resultado",
    "fase-previa": "Prévia da próxima fase",
    "fase-abrir": "Abrir próxima fase",
    "encerrar-previa": "Prévia do encerramento",
    encerrar: "Encerrar competição",
    "vincular-vaga": "Vincular vaga conquistada",
    "cancelar-fases": "Cancelar fases posteriores",
    "vaga-revisar": "Revisar vaga",
    "reiniciar-jogo": "Reiniciar jogo",
    "ajuste-premio": "Ajustar prêmio pago",
};
type Session = {
    actorId: string;
    guildId: string;
    expiresAt: number;
    action?: Action;
    values: Record<string, string | number | boolean>;
    page: number;
    busy: boolean;
    ready?: boolean;
};
const sessions = new Map<string, Session>();
function newSession(actorId: string, guildId: string) {
    for (const [key, s] of sessions) if (s.expiresAt <= Date.now()) sessions.delete(key);
    while (sessions.size >= 500) sessions.delete(sessions.keys().next().value!);
    const token = randomUUID();
    sessions.set(token, { actorId, guildId, expiresAt: Date.now() + 600_000, values: {}, page: 0, busy: false });
    return token;
}
const button = (token: string, operation: string, label: string, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`${COMPETITION_ADMIN_PREFIX}${operation}:${token}`).setLabel(label).setStyle(style);
const fields = (s: Session) => (s.action?.options ?? []).filter((o) => o.name !== "confirmar");
function form(token: string, s: Session) {
    if (s.action?.name === "criar") return competitionCreateModal(`${COMPETITION_ADMIN_PREFIX}form:${token}:${s.page}`);
    const pageFields = fields(s).slice(s.page * 5, s.page * 5 + 5);
    return new ModalBuilder()
        .setCustomId(`${COMPETITION_ADMIN_PREFIX}form:${token}:${s.page}`)
        .setTitle(`${labels[s.action!.name] ?? s.action!.name} (${s.page + 1})`.slice(0, 45))
        .addComponents(
            pageFields.map((o) => {
                const hint =
                    o.choices?.map((c) => `${c.name}: ${c.value}`).join("; ") ??
                    (o.type === 5 ? "sim ou não" : o.type === 7 ? "ID do canal" : o.description);
                const input = new TextInputBuilder()
                    .setCustomId(o.name)
                    .setLabel(`${o.name}${o.required ? " *" : " (opcional)"}`.slice(0, 45))
                    .setStyle(TextInputStyle.Short)
                    .setRequired(o.required ?? false)
                    .setPlaceholder(hint.slice(0, 100))
                    .setMaxLength(1000);
                const saved = s.values[o.name];
                if (saved !== undefined) input.setValue(String(saved));
                return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
            }),
        );
}
async function summary(i: StringSelectMenuInteraction | ModalSubmitInteraction, token: string, s: Session) {
    s.ready = true;
    const lines = [
        `**${labels[s.action!.name]} — confira antes de executar**`,
        ...fields(s).map((o) => `**${o.name}:** ${s.values[o.name] ?? "não informado"}`),
        `${s.action!.description}. Publicação e encerramento exigem a prévia correspondente.`,
    ];
    const chunks: string[] = [];
    let chunk = "";
    for (const line of lines) {
        if (chunk.length + line.length + 1 > 1800) {
            chunks.push(chunk);
            chunk = "";
        }
        chunk += `${line}\n`;
    }
    if (chunk) chunks.push(chunk);
    await i.reply({ content: chunks[0], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    for (const content of chunks.slice(1)) await i.followUp({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    await i.followUp({
        content: "Confirme os dados acima para executar esta ação.",
        components: [
            new ActionRowBuilder<ButtonBuilder>().addComponents(
                button(token, "execute", "Confirmar e executar", ButtonStyle.Danger),
                ...(fields(s).length ? [button(token, "edit", "Editar")] : []),
                button(token, "cancel", "Cancelar"),
            ),
        ],
        flags: MessageFlags.Ephemeral,
    });
}

export async function showCompetitionAdminMenu(client: DreemyClient, i: StringSelectMenuInteraction) {
    const token = newSession(i.user.id, i.guildId!);
    const editions = await client.prisma.dreemycompetitions_editions.findMany({
        where: { guildId: i.guildId! },
        orderBy: { createdAt: "desc" },
        take: 25,
    });
    const rows: ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[] = [];
    if (editions.length)
        rows.push(
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(`${COMPETITION_ADMIN_PREFIX}edition:${token}`)
                    .setPlaceholder("Selecione a competição que quer administrar")
                    .addOptions(
                        editions.map((e) => ({
                            label: e.name.slice(0, 100),
                            description: `${e.season} · ${statusLabel(e.status)}`.slice(0, 100),
                            value: e.uuid,
                        })),
                    ),
            ),
        );
    rows.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`${COMPETITION_ADMIN_PREFIX}action:${token}`)
                .setPlaceholder("Escolha a ação de competição")
                .addOptions(
                    actions.map((a) => ({ label: labels[a.name] ?? a.name, description: a.description.slice(0, 100), value: a.name })),
                ),
        ),
    );
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(button(token, "context", "Ver participantes, jogos e vagas")));
    await i.editReply({
        content:
            "**Competições — painel da staff**\nSelecione uma competição e depois a ação. Todas as ações estão neste painel. O ID pode ser alterado no formulário para acessar edições mais antigas. Campos opcionais podem ficar vazios. O painel expira em 10 minutos.",
        components: rows,
    });
}
export async function handleCompetitionAdminPanel(
    client: DreemyClient,
    i: StringSelectMenuInteraction | ButtonInteraction | ModalSubmitInteraction,
) {
    const [operation, token, page] = i.customId.slice(COMPETITION_ADMIN_PREFIX.length).split(":");
    const s = sessions.get(token);
    if (
        !s ||
        s.expiresAt <= Date.now() ||
        s.actorId !== i.user.id ||
        s.guildId !== i.guildId ||
        !isAdminInteraction(i) ||
        (await isUserBlacklisted(client, i.user.id))
    ) {
        await i.reply({ content: "Painel expirado ou acesso não autorizado. Abra /admin novamente.", flags: MessageFlags.Ephemeral });
        return;
    }
    if (s.busy) {
        await i.reply({ content: "Aguarde a ação em andamento.", flags: MessageFlags.Ephemeral });
        return;
    }
    try {
        if (operation === "edition" && i.isStringSelectMenu()) {
            const edition = await client.prisma.dreemycompetitions_editions.findFirst({ where: { uuid: i.values[0], guildId: s.guildId } });
            if (!edition) throw new Error("Competição não encontrada neste servidor.");
            s.values.id = edition.uuid;
            await i.reply({ content: `Competição selecionada: **${edition.name}**. Agora escolha a ação.`, flags: MessageFlags.Ephemeral });
            return;
        }
        if (operation === "action" && i.isStringSelectMenu()) {
            const action = actions.find((a) => a.name === i.values[0]);
            if (!action) throw new Error("Ação inválida.");
            // Cada formulário tem token próprio: abrir outro não altera uma confirmação anterior.
            const child = newSession(s.actorId, s.guildId),
                next = sessions.get(child)!;
            next.action = action;
            if (s.values.id && action.options?.some((o) => o.name === "id")) next.values.id = s.values.id;
            if (fields(next).length) await i.showModal(form(child, next));
            else await summary(i, child, next);
            return;
        }
        if (operation === "context" && i.isButton()) {
            await i.deferReply({ flags: MessageFlags.Ephemeral });
            if (!s.values.id) throw new Error("Selecione uma competição primeiro.");
            const editionId = String(s.values.id);
            const edition = await client.prisma.dreemycompetitions_editions.findFirst({ where: { uuid: editionId, guildId: s.guildId } });
            if (!edition) throw new Error("Competição não encontrada.");
            const [teams, games, rights] = await Promise.all([
                client.prisma.dreemycompetitions_participants.findMany({ where: { editionId } }),
                client.prisma.dreemycompetitions_fixtures.findMany({ where: { editionId }, orderBy: [{ stage: "asc" }, { round: "asc" }] }),
                client.prisma.dreemycompetitions_entitlements.findMany({ where: { editionId } }),
            ]);
            const names = new Map(teams.map((t) => [t.uuid, t.name]));
            const lines = [
                `**${edition.name} · ${edition.uuid}**`,
                "**Participantes (nome e ID):**",
                ...teams.map((t) => `${t.name}: ${t.uuid}`),
                "**Jogos (confronto e ID):**",
                ...games.map((g) => `${names.get(g.homeId)} × ${names.get(g.awayId)} · ${g.status}: ${g.uuid}`),
                "**Vagas (clube, status e ID):**",
                ...rights.map((r) => `${names.get(r.participantId)} · ${r.status}: ${r.uuid}`),
            ];
            let chunk = "",
                first = true;
            for (const line of [...lines, ""]) {
                if (chunk.length + line.length > 1800 || !line) {
                    if (chunk) {
                        if (first) await i.editReply(chunk);
                        else await i.followUp({ content: chunk, flags: MessageFlags.Ephemeral });
                        first = false;
                    }
                    chunk = "";
                }
                chunk += `${line}\n`;
            }
            return;
        }
        if (!s.action) throw new Error("Escolha uma ação primeiro.");
        if (operation === "form" && i.isModalSubmit()) {
            if (Number(page) !== s.page) throw new Error("Etapa antiga. Use o formulário mais recente.");
            const values: Session["values"] = s.action.name === "criar" ? competitionCreateValues(i) : { ...s.values };
            for (const o of s.action.name === "criar" ? [] : fields(s).slice(s.page * 5, s.page * 5 + 5)) {
                const raw = i.fields.getTextInputValue(o.name).trim();
                if (!raw) {
                    if (o.required) throw new Error(`Preencha ${o.name}.`);
                    delete values[o.name];
                    continue;
                }
                let value: string | number | boolean = raw;
                if (o.type === 4) {
                    if (!/^-?\d+$/.test(raw)) throw new Error(`${o.name}: informe um número inteiro.`);
                    value = Number(raw);
                    if (
                        !Number.isSafeInteger(value) ||
                        (o.min_value !== undefined && value < o.min_value) ||
                        (o.max_value !== undefined && value > o.max_value)
                    )
                        throw new Error(`${o.name}: valor fora dos limites.`);
                } else if (o.type === 5) {
                    if (!["sim", "não", "nao", "true", "false"].includes(raw.toLowerCase())) throw new Error(`${o.name}: use sim ou não.`);
                    value = ["sim", "true"].includes(raw.toLowerCase());
                } else if (o.type === 7) value = raw.replace(/^<#(\d+)>$/, "$1");
                if (o.choices && !o.choices.some((c) => c.value === value))
                    throw new Error(`${o.name}: use ${o.choices.map((c) => c.value).join(", ")}.`);
                values[o.name] = value;
            }
            s.values = values;
            if ((s.page + 1) * 5 < fields(s).length) {
                s.page++;
                await i.reply({
                    content: "Etapa salva. Continue para preencher os campos restantes.",
                    components: [
                        new ActionRowBuilder<ButtonBuilder>().addComponents(
                            button(token, "next", "Continuar"),
                            button(token, "cancel", "Cancelar"),
                        ),
                    ],
                    flags: MessageFlags.Ephemeral,
                });
            } else await summary(i, token, s);
            return;
        }
        if ((operation === "next" || operation === "edit") && i.isButton()) {
            if (operation === "edit") {
                s.page = 0;
                s.ready = false;
            }
            await i.showModal(form(token, s));
            return;
        }
        if (operation === "cancel" && i.isButton()) {
            sessions.delete(token);
            await i.update({ content: "Ação cancelada.", components: [], embeds: [] });
            return;
        }
        if (operation === "execute" && i.isButton()) {
            if (!s.ready) throw new Error("Confira o resumo das etapas antes de confirmar.");
            if (fields(s).some((o) => o.required && s.values[o.name] === undefined))
                throw new Error("Preencha todos os campos obrigatórios.");
            if ((s.page + 1) * 5 < fields(s).length) throw new Error("Conclua as etapas antes de confirmar.");
            s.busy = true;
            const values = { ...s.values, confirmar: true };
            const get = (key: string, required: boolean, type: string) => {
                const value = values[key as keyof typeof values];
                if (value === undefined) {
                    if (required) throw new Error(`Preencha ${key}.`);
                    return null;
                }
                if (typeof value !== type) throw new Error(`Campo ${key} inválido.`);
                return value;
            };
            const adapter: CompetitionAdminInteraction = {
                user: i.user,
                guildId: i.guildId,
                memberPermissions: i.memberPermissions,
                deferReply: i.deferReply.bind(i),
                editReply: i.editReply.bind(i),
                followUp: i.followUp.bind(i),
                options: {
                    getSubcommand: () => s.action!.name,
                    getString: ((key: string, required = false) =>
                        get(key, required, "string")) as CompetitionAdminInteraction["options"]["getString"],
                    getInteger: ((key: string, required = false) =>
                        get(key, required, "number")) as CompetitionAdminInteraction["options"]["getInteger"],
                    getBoolean: ((key: string, required = false) =>
                        get(key, required, "boolean")) as CompetitionAdminInteraction["options"]["getBoolean"],
                    getChannel: ((key: string, required = false) => {
                        const value = get(key, required, "string");
                        return value === null ? null : { id: String(value) };
                    }) as CompetitionAdminInteraction["options"]["getChannel"],
                },
            };
            await executeCompetitionAdmin(client, adapter);
            sessions.delete(token);
            await i.message.edit({ components: [] }).catch(() => undefined);
            return;
        }
        throw new Error("Ação inválida.");
    } catch (error) {
        s.busy = false;
        const content = competitionError(error);
        if (i.deferred || i.replied) await i.editReply({ content, components: [], embeds: [] });
        else
            await i.reply({
                content,
                flags: MessageFlags.Ephemeral,
                components: s.action ? [new ActionRowBuilder<ButtonBuilder>().addComponents(button(token, "edit", "Corrigir campos"))] : [],
            });
    }
}
