import { ROLES_PENDING, syncPlayerRoles } from "../../rp/playerRoles";
import path from "node:path";
import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChatInputCommandInteraction,
    ComponentType,
    EmbedBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    ModalSubmitInteraction,
    RepliableInteraction,
    StringSelectMenuBuilder,
    StringSelectMenuInteraction,
    TextInputBuilder,
    TextInputStyle,
    UserSelectMenuBuilder,
} from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { CLUB_HUMANS_MAX } from "../../config/rp";
import { SERIE_A_CLUBS } from "../../config/serieA";
import { acceptOffer, changeOwner, claimClub, ensureClubBudget, leaveClub, proposeContract, rejectOffer } from "../../economy/clubs";
import { financialTransaction } from "../../economy/wallet";
import { activeClubFor, clubRoster } from "../../rp/store";
import { isAdminInteraction, isUserBlacklisted } from "../../security/authorization";
import { COLORS, MESSAGES, brandFooter, denyText, formatMoney, replyError } from "../../ui/theme";
import { applyClubBanner, clubCrestFor } from "../../ui/clubBanner";

const PANEL_MS = 10 * 60_000;
const MODAL_MS = 5 * 60_000;
const SALARY_MAX = 60_000;
const FEE_MAX = 20_000_000;

const HUB_BANNER_FILE = "club-hub-banner.jpg";
const HUB_COLOR = 0xf8c144;

const ACTIONS = [
    { value: "ver", label: "Clube e elenco", description: "Consulte o dono e os jogadores do seu clube.", emoji: "🏟️" },
    { value: "assumir", label: "Assumir clube", description: "Escolha um clube disponível da Série A.", emoji: "🏳️" },
    { value: "financeiro", label: "Financeiro", description: "Veja as verbas, a folha salarial e seu contrato.", emoji: "💰" },
    { value: "propostas", label: "Propostas", description: "Consulte, aceite, recuse ou cancele negociações pelos botões.", emoji: "📋" },
    {
        value: "convidar",
        label: "Contratar ou renovar",
        description: "O dono seleciona um jogador e propõe o salário semanal.",
        emoji: "✍️",
    },
    {
        value: "transferencia",
        label: "Propor transferência",
        description: "O dono oferece uma taxa e um salário por outro jogador.",
        emoji: "🔁",
    },
    { value: "liberar", label: "Liberar jogador", description: "O dono encerra o vínculo de um jogador do elenco.", emoji: "🚪" },
    { value: "sair", label: "Sair do clube", description: "Solicite sua saída, respeitando as regras do contrato.", emoji: "👋" },
    { value: "passar-dono", label: "Transferir gestão", description: "O dono escolhe um membro para assumir o clube.", emoji: "👑" },
] as const;

type Action = (typeof ACTIONS)[number]["value"];
type Club = { uuid: string; name: string; ownerId: string };
type Reply = string | EmbedBuilder | { embeds: EmbedBuilder[]; files: AttachmentBuilder[] };

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : "Não foi possível concluir a ação.";
}

function parseAmount(raw: string, max: number, label: string): bigint {
    const digits = raw.replace(/\D/g, "");
    if (!digits) throw new Error(`Informe ${label} em reais, só números.`);
    const value = BigInt(digits);
    if (value > BigInt(max)) throw new Error(`${label[0]!.toUpperCase()}${label.slice(1)} acima do máximo de ${formatMoney(BigInt(max))}.`);
    return value;
}

const textField = (id: string, label: string, placeholder: string) =>
    new LabelBuilder()
        .setLabel(label)
        .setTextInputComponent(
            new TextInputBuilder()
                .setCustomId(id)
                .setStyle(TextInputStyle.Short)
                .setPlaceholder(placeholder)
                .setMaxLength(12)
                .setRequired(true),
        );

const userField = (label: string) =>
    new LabelBuilder()
        .setLabel(label)
        .setUserSelectMenuComponent(new UserSelectMenuBuilder().setCustomId("usuario").setMinValues(1).setMaxValues(1).setRequired(true));

const choiceField = (label: string, options: { label: string; value: string; description?: string; default?: boolean }[]) =>
    new LabelBuilder()
        .setLabel(label)
        .setStringSelectMenuComponent(
            new StringSelectMenuBuilder()
                .setCustomId("escolha")
                .setMinValues(1)
                .setMaxValues(1)
                .setRequired(true)
                .addOptions(options.slice(0, 25)),
        );

function menuRow(customId: string) {
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder("Escolha uma ação do clube")
            .addOptions(ACTIONS.map((a) => ({ label: a.label, value: a.value, description: a.description.slice(0, 100), emoji: a.emoji }))),
    );
}

function hubEmbed(client: DreemyClient) {
    const items = ACTIONS.map((a) => `> ***${a.label}*** *— ${a.description}*`).join("\n");
    return new EmbedBuilder()
        .setTitle("Clube · Central de gerenciamento")
        .setColor(HUB_COLOR)
        .setDescription(`> *Seu clube, contratos e finanças em um só lugar.*\n\n${items}`)
        .setImage(`attachment://${HUB_BANNER_FILE}`)
        .setFooter(brandFooter(client, "Clube"));
}

function hubBanner() {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", HUB_BANNER_FILE), { name: HUB_BANNER_FILE });
}

async function clubEmbed(client: DreemyClient, club: Club, title = club.name) {
    const roster = await clubRoster(client, club.uuid);
    const embed = new EmbedBuilder()
        .setTitle(title)
        .setColor(COLORS.brand)
        .setDescription(
            `> *Dono:* <@${club.ownerId}>\n> *Elenco (${roster.length}/${CLUB_HUMANS_MAX}):*\n${roster.map((r) => `> · <@${r.discordId}> (${r.role})`).join("\n")}`,
        )
        .setFooter(brandFooter(client, "Clube"));
    return { embeds: [embed], files: applyClubBanner(embed, club.name) };
}

const LEDGER_LABELS: Record<string, string> = {
    "club.initial": "Verba inicial",
    "club.claim": "Clube assumido",
    "club.grant": "Aporte da staff",
    "club.leave": "Saída de jogador",
    "club.owner": "Troca de gestão",
    "transfer.buy": "Compra de jogador",
    "transfer.sell": "Venda de jogador",
    "contract.accept": "Contrato aceito",
    "competition.prize.adjust": "Premiação",
};

const quote = (text: string) => `> *${text}*`;

async function financeEmbed(client: DreemyClient, club: Club, userId: string, details: boolean): Promise<Reply> {
    const embed = new EmbedBuilder().setTitle(`${club.name} · Financeiro`).setColor(COLORS.brand).setFooter(brandFooter(client, "Clube"));
    const files = applyClubBanner(embed, club.name);
    const crest = clubCrestFor(club.name);
    if (crest) {
        embed.setAuthor({ name: club.name, iconURL: crest.url });
        files.push(crest.file);
    }
    const budget = await financialTransaction(client.prisma, (tx) => ensureClubBudget(tx, club.name));
    const contracts = await client.prisma.dreemyeconomy_contracts.findMany({ where: { clubId: club.uuid, endedAt: null } });
    const committed = contracts.reduce((sum, c) => sum + c.weeklySalary, 0n);
    const season = await client.prisma.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } });
    const awards = await client.prisma.dreemyeconomy_salary_awards.findMany({
        where: { clubName: club.name, status: { in: ["active", "pending"] } },
    });
    const activeBonus = awards.filter((a) => a.status === "active").reduce((sum, a) => sum + a.amount, 0n);
    const pendingBonus = awards.filter((a) => a.status === "pending").reduce((sum, a) => sum + a.amount, 0n);
    const lines = [
        quote(`Transferências: **${formatMoney(budget.transferBalance)}**`),
        quote(`Teto semanal: **${formatMoney(budget.weeklyWageCap)}**`),
        quote(`Folha contratada: **${formatMoney(committed)}**`),
        quote(`Disponível por semana: **${formatMoney(budget.weeklyWageCap - committed)}**`),
        quote(`Despesa anual reservada: **${formatMoney(budget.expenseReserve)}**`),
        quote(`Temporada: ${season?.name ?? "nenhuma"} · janela ${season?.windowOpen ? "aberta" : "fechada"}`),
    ];
    if (activeBonus > 0n)
        lines.push(quote(`Bônus incluído no teto: **+${formatMoney(activeBonus)}/semana**, até encerrar a temporada atual.`));
    if (pendingBonus > 0n) lines.push(quote(`Reservado para a próxima temporada: **+${formatMoney(pendingBonus)}/semana**.`));
    if (details) {
        lines.push("", quote("Contratos:"));
        lines.push(
            ...(contracts.length
                ? contracts.map((c) => quote(`<@${c.discordId}> · **${formatMoney(c.weeklySalary)}**/semana`))
                : [quote("Nenhum contrato vigente.")]),
        );
        const entries = await client.prisma.dreemyeconomy_ledger.findMany({
            where: { account: `club:${club.name}` },
            orderBy: { createdAt: "desc" },
            take: 8,
        });
        lines.push("", quote("Últimos lançamentos:"));
        lines.push(
            ...entries.map((e) =>
                quote(
                    `${LEDGER_LABELS[e.kind] ?? "Lançamento"} · **${formatMoney(e.amount)}** · ${e.createdAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
                ),
            ),
        );
    }
    const own = contracts.find((c) => c.discordId === userId);
    if (!details && own) lines.push(quote(`Seu contrato: **${formatMoney(own.weeklySalary)}**/semana.`));
    embed.setDescription(lines.join("\n").slice(0, 4096));
    return { embeds: [embed], files };
}

async function pendingOffers(client: DreemyClient, userId: string) {
    const owned = await client.prisma.dreemyrp_clubs.findMany({ where: { ownerId: userId }, select: { uuid: true } });
    return client.prisma.dreemyeconomy_offers.findMany({
        where: {
            status: "pending",
            expiresAt: { gt: new Date() },
            OR: [{ discordId: userId }, { proposedBy: userId }, { sellerClubId: { in: owned.map((c) => c.uuid) } }],
        },
        orderBy: { createdAt: "desc" },
        take: 25,
    });
}

type Offer = Awaited<ReturnType<typeof pendingOffers>>[number];

function offerLine(o: Offer) {
    const kind = o.kind === "transfer" ? "Transferência" : "Contrato";
    const seller = o.sellerClubId ? ` · vendedor ${o.sellerAccepted ? "aceitou" : "pendente"}` : "";
    return `> ***${kind}*** *· <@${o.discordId}>*\n> *${formatMoney(o.weeklySalary)}/semana · taxa ${formatMoney(o.fee)} · jogador ${o.playerAccepted ? "aceitou" : "pendente"}${seller}*\n> \`${o.uuid}\``;
}

async function offerChoices(client: DreemyClient, offers: Offer[]) {
    return Promise.all(
        offers.map(async (o) => {
            const player = await client.users.fetch(o.discordId).catch(() => null);
            const kind = o.kind === "transfer" ? "Transferência" : "Contrato";
            return {
                label: `${kind} · ${player?.username ?? o.discordId}`.slice(0, 100),
                value: o.uuid,
                description: `${formatMoney(o.weeklySalary)}/semana · taxa ${formatMoney(o.fee)}`.slice(0, 100),
            };
        }),
    );
}

export default class extends Command {
    constructor() {
        super("clube", "Painel do clube: contratos, transferências e finanças do RP.");
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const userId = interaction.user.id;
        const menuId = `clube:menu:${interaction.id}`;
        await interaction.deferReply();
        const message = await interaction.editReply({ embeds: [hubEmbed(client)], files: [hubBanner()], components: [menuRow(menuId)] });
        const render = async () => {
            await interaction.editReply({ components: [menuRow(menuId)] });
        };

        const collector = message.createMessageComponentCollector({
            componentType: ComponentType.StringSelect,
            time: PANEL_MS,
            filter: (i) => i.customId === menuId,
        });
        collector.on("collect", (select) => {
            void this.handleSelect(client, select, userId, render).catch((error: unknown) => {
                console.error("[clube] falha no painel:", error);
                void replyError(select, MESSAGES.generic).catch(() => undefined);
            });
        });
        collector.on("end", () => {
            void interaction.editReply({ components: [] }).catch(() => undefined);
        });
    }

    private async handleSelect(client: DreemyClient, select: StringSelectMenuInteraction, ownerId: string, render: () => Promise<void>) {
        if (select.user.id !== ownerId) {
            await select.reply({ content: denyText(MESSAGES.notYourButton), flags: MessageFlags.Ephemeral });
            return;
        }
        if (await isUserBlacklisted(client, select.user.id)) {
            await select.reply({ content: denyText(MESSAGES.blacklisted), flags: MessageFlags.Ephemeral });
            return;
        }
        const action = select.values[0] as Action;
        const userId = select.user.id;
        const modalId = `clube:${action}:${select.id}`;
        const ask = async (title: string, fields: LabelBuilder[]): Promise<ModalSubmitInteraction | null> => {
            await select.showModal(
                new ModalBuilder()
                    .setCustomId(modalId)
                    .setTitle(title)
                    .addLabelComponents(...fields),
            );
            await render().catch(() => undefined);
            const submit = await select.awaitModalSubmit({ time: MODAL_MS, filter: (m) => m.customId === modalId }).catch(() => null);
            if (submit) await submit.deferReply({ flags: MessageFlags.Ephemeral });
            return submit;
        };
        const done = async (target: RepliableInteraction, task: () => Promise<Reply>) => {
            try {
                const result = await task();
                await target.editReply(
                    typeof result === "string" ? { content: result } : result instanceof EmbedBuilder ? { embeds: [result] } : result,
                );
            } catch (error) {
                await replyError(target, errorText(error));
            }
        };
        const direct = async (task: () => Promise<Reply>, ephemeral = true) => {
            await select.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : {});
            await render().catch(() => undefined);
            await done(select, task);
        };

        if (action === "ver") {
            const own = (await activeClubFor(client, userId))?.club ?? null;
            if (!own)
                return direct(async () => "Você ainda não está num clube. Use **Assumir clube** ou aceite uma proposta em **Propostas**.");
            return direct(async () => clubEmbed(client, own), false);
        }
        if (action === "assumir") {
            const taken = await client.prisma.dreemyrp_clubs.findMany({ where: { ownerId: { not: "" } }, select: { name: true } });
            const busy = new Set(taken.map((c) => c.name));
            const vacant = SERIE_A_CLUBS.filter((name) => !busy.has(name));
            if (!vacant.length) return direct(async () => "Todos os clubes da Série A já têm dono.");
            await select.deferReply({ flags: MessageFlags.Ephemeral });
            await render().catch(() => undefined);
            const prefix = `clube:claim:${select.id}`;
            let chosen: string = vacant[0]!;
            const preview = (notice = "") => {
                const embed = new EmbedBuilder()
                    .setTitle(chosen)
                    .setColor(HUB_COLOR)
                    .setDescription(
                        `> *Clube vago da Série A.*\n> *Confirme para assumir a gestão ou escolha outro clube no menu.*${notice ? `\n\n${notice}` : ""}`,
                    )
                    .setFooter(brandFooter(client, "Assumir clube"));
                return {
                    embeds: [embed],
                    files: applyClubBanner(embed, chosen),
                    attachments: [],
                    components: [
                        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                            new StringSelectMenuBuilder()
                                .setCustomId(`${prefix}:pick`)
                                .setPlaceholder("Escolher outro clube")
                                .addOptions(vacant.map((name) => ({ label: name, value: name, default: name === chosen }))),
                        ),
                        new ActionRowBuilder<ButtonBuilder>().addComponents(
                            new ButtonBuilder()
                                .setCustomId(`${prefix}:confirm`)
                                .setLabel(`Assumir ${chosen}`.slice(0, 80))
                                .setStyle(ButtonStyle.Success),
                            new ButtonBuilder().setCustomId(`${prefix}:cancel`).setLabel("Cancelar").setStyle(ButtonStyle.Secondary),
                        ),
                    ],
                };
            };
            const prompt = await select.editReply(preview());
            const claimCollector = prompt.createMessageComponentCollector({ time: MODAL_MS, filter: (c) => c.customId.startsWith(prefix) });
            let working = false;
            claimCollector.on("collect", async (component) => {
                if (working) return void component.deferUpdate().catch(() => undefined);
                working = true;
                try {
                    await component.deferUpdate();
                    if (component.isStringSelectMenu()) {
                        chosen = component.values[0] ?? chosen;
                        await select.editReply(preview());
                    } else if (component.customId.endsWith(":cancel")) {
                        claimCollector.stop("cancel");
                        await select.editReply({ content: "Nenhum clube assumido.", embeds: [], attachments: [], components: [] });
                    } else {
                        try {
                            await claimClub(client.prisma, userId, chosen, select.guildId);
                        } catch (error) {
                            await select.editReply(preview(`> ${denyText(errorText(error))}`));
                            return;
                        }
                        claimCollector.stop("claimed");
                        const rolesSynced = await syncPlayerRoles(client, select.guildId, userId);
                        const club = await client.prisma.dreemyrp_clubs.findUniqueOrThrow({ where: { name: chosen } });
                        const reply = await clubEmbed(client, club, `Você assumiu ${chosen}`);
                        reply.embeds[0]!.addFields({
                            name: "Próximo passo",
                            value:
                                "> *Veja **Financeiro** no painel. O dono precisa propor e aceitar o próprio contrato para receber salário.*" +
                                (rolesSynced ? "" : `\n\n${ROLES_PENDING}`),
                        });
                        await select.editReply({ ...reply, attachments: [], components: [] });
                    }
                } catch (error) {
                    console.error("[clube] falha ao assumir:", error);
                } finally {
                    working = false;
                }
            });
            claimCollector.on("end", (_, reason) => {
                if (reason === "time") void select.editReply({ components: [] }).catch(() => undefined);
            });
            return;
        }
        if (action === "financeiro") {
            const own = (await activeClubFor(client, userId))?.club ?? null;
            if (!isAdminInteraction(select)) {
                return direct(async () => {
                    if (!own) throw new Error("Você não está num clube. Use **Assumir clube** ou aceite um contrato.");
                    return financeEmbed(client, own, userId, own.ownerId === userId);
                });
            }
            const submit = await ask("Financeiro do clube", [
                choiceField(
                    "Clube",
                    SERIE_A_CLUBS.map((name) => ({ label: name, value: name, default: name === own?.name })),
                ),
            ]);
            if (!submit) return;
            const name = submit.fields.getStringSelectValues("escolha")[0]!;
            return done(submit, async () => {
                const club = await client.prisma.dreemyrp_clubs.findUnique({ where: { name } });
                if (!club) throw new Error("Esse clube ainda não foi assumido.");
                return financeEmbed(client, club, userId, true);
            });
        }
        if (action === "convidar" || action === "transferencia") {
            const transfer = action === "transferencia";
            const fields = [userField(transfer ? "Jogador de outro clube" : "Jogador (pode ser você)")];
            if (transfer) fields.push(textField("valor", "Taxa de transferência (R$)", `0 a ${FEE_MAX}`));
            fields.push(textField("salario", "Salário semanal (R$)", `0 a ${SALARY_MAX}`));
            const submit = await ask(transfer ? "Propor transferência" : "Contratar ou renovar", fields);
            if (!submit) return;
            return done(submit, async () => {
                const target = submit.fields.getSelectedUsers("usuario", true).first()!;
                const salary = parseAmount(submit.fields.getTextInputValue("salario"), SALARY_MAX, "o salário");
                const fee = transfer ? parseAmount(submit.fields.getTextInputValue("valor"), FEE_MAX, "a taxa") : undefined;
                const offer = await proposeContract(client.prisma, userId, target.id, salary, fee);
                return `Proposta \`${offer.uuid}\` criada, válida por 72h.\nSalário: **${formatMoney(offer.weeklySalary)}/semana**. Taxa: **${formatMoney(offer.fee)}**.\nO jogador ${offer.kind === "transfer" ? "e o dono vendedor aceitam" : "aceita"} em **/clube → Propostas**. Nenhum valor foi cobrado ainda.`;
            });
        }
        if (action === "propostas") {
            await select.deferReply({ flags: MessageFlags.Ephemeral });
            await render().catch(() => undefined);
            const prefix = `clube:offers:${select.id}`;
            let chosen: string | null = null;
            let notice = "";
            const view = async () => {
                const offers = await pendingOffers(client, userId);
                if (!offers.length) return { content: `${notice}\nNenhuma proposta pendente.`.trim(), embeds: [], components: [] };
                if (!chosen || !offers.some((o) => o.uuid === chosen)) chosen = offers[0]!.uuid;
                const choices = await offerChoices(client, offers);
                const embed = new EmbedBuilder()
                    .setTitle("Clube · Propostas")
                    .setColor(HUB_COLOR)
                    .setDescription(offers.map(offerLine).join("\n\n").slice(0, 4096))
                    .setFooter(brandFooter(client, "Escolha a proposta no menu e use os botões"));
                return {
                    content: notice,
                    embeds: [embed],
                    components: [
                        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                            new StringSelectMenuBuilder()
                                .setCustomId(`${prefix}:pick`)
                                .addOptions(choices.map((c) => ({ ...c, default: c.value === chosen }))),
                        ),
                        new ActionRowBuilder<ButtonBuilder>().addComponents(
                            new ButtonBuilder().setCustomId(`${prefix}:accept`).setLabel("Aceitar").setStyle(ButtonStyle.Success),
                            new ButtonBuilder()
                                .setCustomId(`${prefix}:reject`)
                                .setLabel("Recusar ou cancelar")
                                .setStyle(ButtonStyle.Danger),
                        ),
                    ],
                };
            };
            const prompt = await select.editReply(await view());
            const offersCollector = prompt.createMessageComponentCollector({
                time: MODAL_MS,
                filter: (c) => c.customId.startsWith(prefix),
            });
            let working = false;
            offersCollector.on("collect", async (component) => {
                if (working) return void component.deferUpdate().catch(() => undefined);
                working = true;
                try {
                    await component.deferUpdate();
                    if (component.isStringSelectMenu()) {
                        chosen = component.values[0] ?? chosen;
                        notice = "";
                    } else if (chosen) {
                        try {
                            if (component.customId.endsWith(":accept"))
                                notice = await acceptOffer(client.prisma, userId, chosen, select.guildId, (id) =>
                                    syncPlayerRoles(client, select.guildId, id),
                                );
                            else {
                                await rejectOffer(client.prisma, userId, chosen);
                                notice = "Proposta encerrada sem cobrança.";
                            }
                        } catch (error) {
                            notice = denyText(errorText(error));
                        }
                    }
                    await select.editReply(await view());
                } catch (error) {
                    console.error("[clube] falha nas propostas:", error);
                } finally {
                    working = false;
                }
            });
            offersCollector.on("end", () => void select.editReply({ components: [] }).catch(() => undefined));
            return;
        }
        if (action === "liberar" || action === "passar-dono") {
            const release = action === "liberar";
            const submit = await ask(release ? "Liberar jogador" : "Transferir gestão", [userField(release ? "Jogador" : "Novo dono")]);
            if (!submit) return;
            return done(submit, async () => {
                const target = submit.fields.getSelectedUsers("usuario", true).first()!;
                if (release) {
                    await leaveClub(client.prisma, userId, target.id, select.guildId);
                    const synced = await syncPlayerRoles(client, select.guildId, target.id);
                    return "Vínculo encerrado. Não haverá novos salários deste contrato." + (synced ? "" : ` ${ROLES_PENDING}`);
                }
                await changeOwner(client.prisma, userId, target.id);
                return "Gestão transferida. Saldos e teto salarial continuam pertencendo ao clube.";
            });
        }
        if (action === "sair") {
            await select.deferReply({ flags: MessageFlags.Ephemeral });
            await render().catch(() => undefined);
            const confirmId = `clube:sair:${select.id}`;
            const prompt = await select.editReply({
                content: "Tem certeza que quer sair do clube?",
                components: [
                    new ActionRowBuilder<ButtonBuilder>().addComponents(
                        new ButtonBuilder().setCustomId(confirmId).setLabel("Sair do clube").setStyle(ButtonStyle.Danger),
                    ),
                ],
            });
            const click = await prompt
                .awaitMessageComponent({ componentType: ComponentType.Button, time: 60_000, filter: (b) => b.customId === confirmId })
                .catch(() => null);
            if (!click) {
                await select.editReply({ content: "Saída cancelada.", components: [] });
                return;
            }
            await click.deferUpdate();
            try {
                await leaveClub(client.prisma, userId, undefined, select.guildId);
                const synced = await syncPlayerRoles(client, select.guildId, userId);
                await select.editReply({
                    content: "Vínculo encerrado. Não haverá novos salários deste contrato." + (synced ? "" : ` ${ROLES_PENDING}`),
                    components: [],
                });
                await render();
            } catch (error) {
                await select.editReply({ content: denyText(errorText(error)), components: [] });
            }
        }
    }
}
