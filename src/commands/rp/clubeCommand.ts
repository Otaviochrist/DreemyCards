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
    PermissionFlagsBits,
    RepliableInteraction,
    StringSelectMenuBuilder,
    StringSelectMenuInteraction,
    UserSelectMenuBuilder,
} from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { CLUB_HUMANS_MAX } from "../../config/rp";
import { SERIE_A_CLUBS } from "../../config/serieA";
import {
    acceptPendingOffer,
    claimVacantClub,
    clubByName,
    clubFinance,
    leaveOwnClub,
    marketOriginTerms,
    releasePayment,
    pendingOffersFor,
    proposeOffer,
    rejectPendingOffer,
    releasePlayer,
    transferOwnership,
    vacantClubs,
    type ClubRef,
    type PendingOffer,
    type ServiceResult,
} from "../../rp/clubService";
import { activeClubFor, clubRoster } from "../../rp/store";
import { isAdminInteraction, isUserBlacklisted } from "../../security/authorization";
import { COLORS, MESSAGES, brandFooter, denyText, formatMoney, replyError } from "../../ui/theme";
import { applyClubBanner, clubCrestFor } from "../../ui/clubBanner";
import { contractCard, contractTermFields, marketKind, offerResponseRow, readContractTerms } from "../../rp/clubOfferUi";
import { userErrorText } from "../../functions/userError";

const PANEL_MS = 10 * 60_000;
const MODAL_MS = 5 * 60_000;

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
        description: "O dono propõe salário e camisa para um contrato de um ano.",
        emoji: "✍️",
    },
    {
        value: "transferencia",
        label: "Propor transferência",
        description: "O dono oferece uma taxa e um salário por outro jogador.",
        emoji: "🔁",
    },
    {
        value: "emprestimo",
        label: "Propor empréstimo",
        description: "Negocie prazo, taxa e divisão do salário com o clube de origem.",
        emoji: "🤝",
    },
    {
        value: "multa",
        label: "Contratar pela multa",
        description: "Pague a cláusula do contrato atual com o aceite do jogador.",
        emoji: "📄",
    },
    { value: "liberar", label: "Liberar jogador", description: "O dono encerra o vínculo de um jogador do elenco.", emoji: "🚪" },
    { value: "sair", label: "Sair do clube", description: "Solicite sua saída, respeitando as regras do contrato.", emoji: "👋" },
    { value: "passar-dono", label: "Transferir gestão", description: "O dono escolhe um membro para assumir o clube.", emoji: "👑" },
] as const;

type Action = (typeof ACTIONS)[number]["value"];
type Club = ClubRef;
type Reply = string | EmbedBuilder | { embeds: EmbedBuilder[]; files: AttachmentBuilder[] };

function errorText(error: unknown): string {
    return userErrorText(error, "clube");
}

/** Converte um resultado do serviço em valor ou lança a causa, para fluxos que já tratam erro via `done`. */
function unwrap<T>(result: ServiceResult<T>): T {
    if (!result.ok) throw new Error(result.cause);
    return result.data;
}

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
    const { budget, contracts, loans, committed, season, activeBonus, pendingBonus, ledger } = await clubFinance(
        client.prisma,
        club,
        details,
    );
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
    const contractTerms = (contract: (typeof contracts)[number]) => {
        const salary = `**${formatMoney(contract.weeklySalary)}**/semana`;
        const clause = contract.releaseClause ? ` · multa ${formatMoney(contract.releaseClause)}` : "";
        const loan = loans.find((row) => row.borrowerContractId === contract.uuid);
        if (loan) {
            const wage = contract.weeklySalary + loan.originWage;
            return `${salary} deste clube · ${formatMoney(wage)}/semana no total · camisa ${contract.shirtNumber} · retorno <t:${Math.floor(loan.endsAt.getTime() / 1000)}:D>`;
        }
        return contract.validUntil
            ? `${salary} · camisa ${contract.shirtNumber}${clause} · vence <t:${Math.floor(contract.validUntil.getTime() / 1000)}:D>`
            : salary;
    };
    if (details) {
        lines.push("", quote("Contratos:"));
        lines.push(
            ...(contracts.length
                ? contracts.map((c) => quote(`<@${c.discordId}> · ${contractTerms(c)}`))
                : [quote("Nenhum contrato vigente.")]),
        );
        lines.push("", quote("Últimos lançamentos:"));
        lines.push(
            ...ledger.map((e) =>
                quote(
                    `${LEDGER_LABELS[e.kind] ?? "Lançamento"} · **${formatMoney(e.amount)}** · ${e.createdAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
                ),
            ),
        );
    }
    const own = contracts.find((c) => c.discordId === userId);
    if (!details && own) lines.push(quote(`Seu contrato · ${contractTerms(own)}`));
    for (const loan of loans.filter((row) => row.originClubId === club.uuid && (details || row.discordId === userId)))
        lines.push(
            quote(
                `Emprestado · <@${loan.discordId}> · parcela deste clube ${formatMoney(loan.originWage)}/semana · retorno <t:${Math.floor(loan.endsAt.getTime() / 1000)}:D>`,
            ),
        );
    embed.setDescription(lines.join("\n").slice(0, 4096));
    return { embeds: [embed], files };
}

type Offer = PendingOffer;

const MARKET_LABELS = { contract: "Contrato", transfer: "Transferência", loan: "Empréstimo", release: "Contratação pela multa" };

function offerLine(o: Offer) {
    const kind = MARKET_LABELS[marketKind(o.kind)];
    if (o.shirtNumber != null) {
        const awaiting = [
            ...(!o.buyerAccepted ? [o.proposedBy] : []),
            ...(!o.playerAccepted ? [o.discordId] : []),
            ...(o.kind !== "release" && o.sellerOwnerId && !o.sellerAccepted ? [o.sellerOwnerId] : []),
        ];
        const duration = o.loanMonths ? `${o.loanMonths} mês(es) · destino ${o.borrowerShare}% do salário` : "1 ano";
        return `> ***${kind}*** *· <@${o.discordId}>*\n> *${formatMoney(o.weeklySalary)}/semana · camisa ${o.shirtNumber} · ${duration}*\n> *Aguardando ${awaiting.map((id) => `<@${id}>`).join(", ")}*`;
    }
    const seller = o.sellerClubId ? ` · vendedor ${o.sellerAccepted ? "aceitou" : "pendente"}` : "";
    return `> ***${kind}*** *· <@${o.discordId}>*\n> *${formatMoney(o.weeklySalary)}/semana · taxa ${formatMoney(o.fee)} · jogador ${o.playerAccepted ? "aceitou" : "pendente"}${seller}*\n> \`${o.uuid}\``;
}

async function offerChoices(client: DreemyClient, offers: Offer[]) {
    return Promise.all(
        offers.map(async (o) => {
            const player = await client.users.fetch(o.discordId).catch(() => null);
            const kind = MARKET_LABELS[marketKind(o.kind)];
            return {
                label: `${kind} · ${player?.username ?? o.discordId}`.slice(0, 100),
                value: o.uuid,
                description:
                    `${formatMoney(o.weeklySalary)}/semana · ${o.shirtNumber != null ? `camisa ${o.shirtNumber}` : `taxa ${formatMoney(o.fee)}`}`.slice(
                        0,
                        100,
                    ),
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
            const submit = await select
                .awaitModalSubmit({ time: MODAL_MS, filter: (m) => m.customId === modalId && m.user.id === userId })
                .catch(() => null);
            if (submit) await submit.deferReply({ flags: MessageFlags.Ephemeral });
            if (submit && (await isUserBlacklisted(client, submit.user.id))) {
                await replyError(submit, MESSAGES.blacklisted);
                return null;
            }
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
            const vacant = await vacantClubs(client.prisma);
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
                        const claimed = await claimVacantClub(client.prisma, userId, chosen, select.guildId);
                        if (!claimed.ok) {
                            await select.editReply(preview(`> ${denyText(claimed.cause)}`));
                            return;
                        }
                        claimCollector.stop("claimed");
                        const rolesSynced = await syncPlayerRoles(client, select.guildId, userId);
                        const reply = await clubEmbed(client, claimed.data, `Você assumiu ${chosen}`);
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
                const club = await clubByName(client.prisma, name);
                if (!club) throw new Error("Esse clube ainda não foi assumido.");
                return financeEmbed(client, club, userId, true);
            });
        }
        if (action === "convidar" || action === "transferencia" || action === "emprestimo" || action === "multa") {
            const kind = { convidar: "contract", transferencia: "transfer", emprestimo: "loan", multa: "release" }[action] as
                "contract" | "transfer" | "loan" | "release";
            const label = kind === "contract" ? "Contrato de um ano" : MARKET_LABELS[kind];
            const submit = await ask(label, [
                userField(kind === "contract" ? "Jogador (pode ser você)" : "Jogador de outro clube"),
                ...contractTermFields(kind),
            ]);
            if (!submit) return;
            return done(submit, async () => {
                const target = submit.fields.getSelectedUsers("usuario", true).first()!;
                if (!submit.guildId || !submit.channel?.isSendable())
                    throw new Error("Abra o painel em um canal onde o bot possa publicar.");
                const sendPermission = submit.channel.isThread()
                    ? PermissionFlagsBits.SendMessagesInThreads
                    : PermissionFlagsBits.SendMessages;
                if (
                    !submit.appPermissions?.has([
                        PermissionFlagsBits.ViewChannel,
                        sendPermission,
                        PermissionFlagsBits.EmbedLinks,
                        PermissionFlagsBits.AttachFiles,
                    ])
                )
                    throw new Error("O bot precisa de permissão para enviar mensagens, imagens e embeds neste canal.");
                const terms = readContractTerms(submit, kind);
                const club = (await activeClubFor(client, userId))?.club;
                if (club?.ownerId !== userId) throw new Error("Só o dono do clube pode fazer isso.");
                const original = kind === "loan" || kind === "release" ? await marketOriginTerms(client.prisma, target.id) : null;
                if (kind === "loan" && !original) throw new Error("O jogador precisa de um contrato de origem.");
                if (kind === "release" && !original?.releaseClause) throw new Error("O contrato atual não possui multa rescisória.");
                const fee = kind === "release" ? (original?.releaseClause ?? undefined) : terms.fee;
                const salary = kind === "loan" ? original!.weeklySalary : terms.salary;
                const sendId = `${modalId}:enviar`;
                const preview = await submit.editReply({
                    ...contractCard(`${label} · revisão`, club.name, target.id, salary, terms.shirtNumber, null, undefined, {
                        ...terms,
                        fee,
                        kind,
                    }),
                    components: [
                        new ActionRowBuilder<ButtonBuilder>().addComponents(
                            new ButtonBuilder().setCustomId(sendId).setLabel("Publicar proposta").setStyle(ButtonStyle.Primary),
                        ),
                    ],
                });
                const send = await preview
                    .awaitMessageComponent({
                        componentType: ComponentType.Button,
                        filter: (click) => click.customId === sendId && click.user.id === userId,
                        time: MODAL_MS,
                    })
                    .catch(() => null);
                if (send) await send.deferUpdate();
                await submit.editReply({ components: [] });
                if (!send) return "Tempo esgotado. Abra o painel para preparar outra proposta.";
                if (await isUserBlacklisted(client, send.user.id)) throw new Error(MESSAGES.blacklisted);
                unwrap(
                    await proposeOffer(client.prisma, userId, target.id, salary, fee, {
                        kind,
                        shirtNumber: terms.shirtNumber,
                        releaseClause: terms.releaseClause,
                        loanMonths: terms.loanMonths,
                        borrowerShare: terms.borrowerShare,
                        sourceContractId: original?.uuid,
                        guildId: submit.guildId,
                        channelId: submit.channel.id,
                        clubId: club.uuid,
                    }),
                );
                return "Proposta registrada por 72h. O bot vai publicá-la neste canal. As partes também podem responder em **/clube → Propostas**.";
            });
        }
        if (action === "propostas") {
            await select.deferReply({ flags: MessageFlags.Ephemeral });
            await render().catch(() => undefined);
            const prefix = `clube:offers:${select.id}`;
            let chosen: string | null = null;
            let notice = "";
            const view = async () => {
                const offers = await pendingOffersFor(client.prisma, userId, select.guildId);
                if (!offers.length) return { content: `${notice}\nNenhuma proposta pendente.`.trim(), embeds: [], components: [] };
                if (!chosen || !offers.some((o) => o.uuid === chosen)) chosen = offers[0]!.uuid;
                const selected = offers.find((o) => o.uuid === chosen)!;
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
                        selected.shirtNumber != null
                            ? offerResponseRow(selected.uuid, selected.revision)
                            : new ActionRowBuilder<ButtonBuilder>().addComponents(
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
                filter: (c) => c.customId.startsWith(prefix) && c.user.id === userId,
            });
            let working = false;
            offersCollector.on("collect", async (component) => {
                if (working) return void component.deferUpdate().catch(() => undefined);
                working = true;
                try {
                    await component.deferUpdate();
                    if (await isUserBlacklisted(client, component.user.id)) {
                        await component.followUp({ content: denyText(MESSAGES.blacklisted), flags: MessageFlags.Ephemeral });
                        return;
                    }
                    if (component.isStringSelectMenu()) {
                        chosen = component.values[0] ?? chosen;
                        notice = "";
                    } else if (chosen) {
                        if (component.customId.endsWith(":accept")) {
                            const accepted = await acceptPendingOffer(client.prisma, userId, chosen, select.guildId, (id) =>
                                syncPlayerRoles(client, select.guildId, id),
                            );
                            notice = accepted.ok ? accepted.data : denyText(accepted.cause);
                        } else {
                            const rejected = await rejectPendingOffer(client.prisma, userId, chosen, undefined, select.guildId);
                            notice = rejected.ok ? "Proposta encerrada sem cobrança." : denyText(rejected.cause);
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
                    unwrap(await releasePlayer(client.prisma, userId, target.id, select.guildId));
                    const synced = await syncPlayerRoles(client, select.guildId, target.id);
                    return "Vínculo encerrado. Não haverá novos salários deste contrato." + (synced ? "" : ` ${ROLES_PENDING}`);
                }
                unwrap(await transferOwnership(client.prisma, userId, target.id));
                return "Gestão transferida. Saldos e teto salarial continuam pertencendo ao clube.";
            });
        }
        if (action === "sair") {
            await select.deferReply({ flags: MessageFlags.Ephemeral });
            await render().catch(() => undefined);
            const confirmId = `clube:sair:${select.id}`;
            const payment = await releasePayment(client.prisma, userId);
            const prompt = await select.editReply({
                content: payment
                    ? `Pagar **${formatMoney(payment.amount)}** da sua carteira para rescindir o contrato e sair do clube?`
                    : "Tem certeza que quer sair do clube?",
                components: [
                    new ActionRowBuilder<ButtonBuilder>().addComponents(
                        new ButtonBuilder()
                            .setCustomId(confirmId)
                            .setLabel(payment ? "Pagar multa e sair" : "Sair do clube")
                            .setStyle(ButtonStyle.Danger),
                    ),
                ],
            });
            const click = await prompt
                .awaitMessageComponent({
                    componentType: ComponentType.Button,
                    time: 60_000,
                    filter: (b) => b.customId === confirmId && b.user.id === userId,
                })
                .catch(() => null);
            if (!click) {
                await select.editReply({ content: "Saída cancelada.", components: [] });
                return;
            }
            await click.deferUpdate();
            if (await isUserBlacklisted(client, click.user.id)) {
                await select.editReply({ content: denyText(MESSAGES.blacklisted), components: [] });
                return;
            }
            const left = await leaveOwnClub(client.prisma, userId, select.guildId, payment ?? undefined);
            if (!left.ok) {
                await select.editReply({ content: denyText(left.cause), components: [] });
                return;
            }
            try {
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
