import { AutocompleteInteraction, ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { CLUB_HUMANS_MAX } from "../../config/rp";
import { canonSerieAClub, suggestSerieA } from "../../config/serieA";
import { acceptOffer, changeOwner, claimClub, ensureClubBudget, leaveClub, proposeContract, rejectOffer } from "../../economy/clubs";
import { financialTransaction } from "../../economy/wallet";
import { activeClubFor, clubRoster } from "../../rp/store";
import { isAdminInteraction } from "../../security/authorization";
import { COLORS, brandFooter, formatMoney, replyError } from "../../ui/theme";
import { applyClubBanner } from "../../ui/clubBanner";

export default class extends Command {
    constructor() {
        super("clube", "Clube, contratos e finanças do RP.");
    }

    buildCommand() {
        this.guildOnly()
            .addSubcommand((s) => s.setName("ver").setDescription("Ver seu clube"))
            .addSubcommand((s) =>
                s
                    .setName("assumir")
                    .setDescription("Assumir um clube vago da Série A")
                    .addStringOption((o) => o.setName("nome").setDescription("Clube da Série A").setRequired(true).setAutocomplete(true)),
            )
            .addSubcommand((s) =>
                s
                    .setName("financeiro")
                    .setDescription("Ver orçamento e folha do clube")
                    .addStringOption((o) => o.setName("nome").setDescription("Outro clube (somente staff)").setAutocomplete(true)),
            )
            .addSubcommand((s) =>
                s
                    .setName("convidar")
                    .setDescription("Propor contrato ou renovar salário")
                    .addUserOption((o) => o.setName("usuario").setDescription("Jogador, inclusive você").setRequired(true))
                    .addIntegerOption((o) =>
                        o
                            .setName("salario")
                            .setDescription("Salário semanal em reais")
                            .setMinValue(0)
                            .setMaxValue(60_000)
                            .setRequired(true),
                    ),
            )
            .addSubcommand((s) =>
                s
                    .setName("propor-transferencia")
                    .setDescription("Oferecer taxa e salário por atleta de outro clube")
                    .addUserOption((o) => o.setName("usuario").setDescription("Jogador de outro clube").setRequired(true))
                    .addIntegerOption((o) =>
                        o
                            .setName("valor")
                            .setDescription("Taxa de transferência em reais")
                            .setMinValue(0)
                            .setMaxValue(20_000_000)
                            .setRequired(true),
                    )
                    .addIntegerOption((o) =>
                        o
                            .setName("salario")
                            .setDescription("Salário semanal em reais")
                            .setMinValue(0)
                            .setMaxValue(60_000)
                            .setRequired(true),
                    ),
            )
            .addSubcommand((s) =>
                s
                    .setName("aceitar")
                    .setDescription("Aceitar contrato ou transferência (jogador/vendedor)")
                    .addStringOption((o) => o.setName("id").setDescription("ID da proposta").setRequired(true)),
            )
            .addSubcommand((s) =>
                s
                    .setName("recusar")
                    .setDescription("Recusar ou cancelar proposta")
                    .addStringOption((o) => o.setName("id").setDescription("ID da proposta").setRequired(true)),
            )
            .addSubcommand((s) => s.setName("propostas").setDescription("Listar suas propostas pendentes"))
            .addSubcommand((s) =>
                s
                    .setName("liberar")
                    .setDescription("Encerrar contrato e liberar jogador do seu clube")
                    .addUserOption((o) => o.setName("usuario").setDescription("Jogador").setRequired(true)),
            )
            .addSubcommand((s) => s.setName("sair").setDescription("Sair quando não há contrato vigente"))
            .addSubcommand((s) =>
                s
                    .setName("passar-dono")
                    .setDescription("Passar a gestão a um membro do clube")
                    .addUserOption((o) => o.setName("usuario").setDescription("Novo dono").setRequired(true)),
            );
    }

    override async handleAutocomplete(client: DreemyClient, interaction: AutocompleteInteraction) {
        const clubs = await client.prisma.dreemyrp_clubs.findMany({ where: { ownerId: { not: "" } }, select: { name: true } });
        const taken = interaction.options.getSubcommand() === "assumir" ? new Set(clubs.map((c) => c.name)) : new Set<string>();
        await interaction.respond(suggestSerieA(interaction.options.getFocused(), taken));
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sub = interaction.options.getSubcommand();
        await interaction.deferReply({ flags: sub === "ver" ? undefined : MessageFlags.Ephemeral });
        try {
            const userId = interaction.user.id;
            if (sub === "assumir") {
                const name = canonSerieAClub(interaction.options.getString("nome", true));
                if (!name) throw new Error("Escolha um clube da Série A no autocomplete.");
                await claimClub(client.prisma, userId, name);
                const claimed = new EmbedBuilder()
                    .setTitle(`Você assumiu ${name}`)
                    .setColor(COLORS.brand)
                    .setDescription("Consulte /clube financeiro. O dono precisa propor e aceitar o próprio contrato para receber salário.")
                    .setFooter(brandFooter(client, "Clube"));
                return interaction.editReply({ embeds: [claimed], files: applyClubBanner(claimed, name) });
            }
            if (sub === "convidar" || sub === "propor-transferencia") {
                const offer = await proposeContract(
                    client.prisma,
                    userId,
                    interaction.options.getUser("usuario", true).id,
                    BigInt(interaction.options.getInteger("salario", true)),
                    sub === "propor-transferencia" ? BigInt(interaction.options.getInteger("valor", true)) : undefined,
                );
                return interaction.editReply(
                    `Proposta \`${offer.uuid}\` criada, válida por 72h.\nSalário: **${formatMoney(offer.weeklySalary)}/semana**. Taxa: **${formatMoney(offer.fee)}**.\nO jogador ${offer.kind === "transfer" ? "e o dono vendedor usam" : "usa"} \`/clube aceitar id:${offer.uuid}\`. Também aparece em /clube propostas. Nenhum valor foi cobrado ainda.`,
                );
            }
            if (sub === "aceitar")
                return interaction.editReply(await acceptOffer(client.prisma, userId, interaction.options.getString("id", true)));
            if (sub === "recusar") {
                await rejectOffer(client.prisma, userId, interaction.options.getString("id", true));
                return interaction.editReply("Proposta encerrada sem cobrança.");
            }
            if (sub === "liberar" || sub === "sair") {
                await leaveClub(client.prisma, userId, sub === "liberar" ? interaction.options.getUser("usuario", true).id : undefined);
                return interaction.editReply("Vínculo encerrado. Não haverá novos salários deste contrato.");
            }
            if (sub === "passar-dono") {
                await changeOwner(client.prisma, userId, interaction.options.getUser("usuario", true).id);
                return interaction.editReply("Gestão transferida. Saldos e teto salarial continuam pertencendo ao clube.");
            }
            if (sub === "propostas") {
                const owned = await client.prisma.dreemyrp_clubs.findMany({ where: { ownerId: userId }, select: { uuid: true } });
                const ids = owned.map((c) => c.uuid);
                const offers = await client.prisma.dreemyeconomy_offers.findMany({
                    where: {
                        status: "pending",
                        expiresAt: { gt: new Date() },
                        OR: [{ discordId: userId }, { proposedBy: userId }, { sellerClubId: { in: ids } }],
                    },
                    orderBy: { createdAt: "desc" },
                    take: 15,
                });
                return interaction.editReply(
                    offers.length
                        ? offers
                              .map(
                                  (o) =>
                                      `\`${o.uuid}\` · ${o.kind === "transfer" ? "Transferência" : "Contrato"} · <@${o.discordId}>\n${formatMoney(o.weeklySalary)}/semana · taxa ${formatMoney(o.fee)} · jogador ${o.playerAccepted ? "aceitou" : "pendente"}${o.sellerClubId ? ` · vendedor ${o.sellerAccepted ? "aceitou" : "pendente"}` : ""}`,
                              )
                              .join("\n\n")
                              .slice(0, 1950)
                        : "Nenhuma proposta pendente.",
                );
            }
            const pack = await activeClubFor(client, userId);
            const requested = sub === "financeiro" ? interaction.options.getString("nome") : null;
            if (requested && !isAdminInteraction(interaction)) throw new Error("Só a staff consulta outro clube.");
            const club = requested ? await client.prisma.dreemyrp_clubs.findUnique({ where: { name: requested } }) : pack?.club;
            if (!club) throw new Error("Você não está num clube. Use /clube assumir ou aceite um contrato.");
            const roster = await clubRoster(client, club.uuid);
            const embed = new EmbedBuilder().setTitle(club.name).setColor(COLORS.brand).setFooter(brandFooter(client, "Clube"));
            const files = applyClubBanner(embed, club.name, sub === "ver");
            if (sub === "ver") {
                embed.setDescription(
                    `Dono: <@${club.ownerId}>\nElenco (${roster.length}/${CLUB_HUMANS_MAX}):\n${roster.map((r) => `· <@${r.discordId}> (${r.role})`).join("\n")}`,
                );
            } else {
                const budget = await financialTransaction(client.prisma, (tx) => ensureClubBudget(tx, club.name));
                const contracts = await client.prisma.dreemyeconomy_contracts.findMany({ where: { clubId: club.uuid, endedAt: null } });
                const committed = contracts.reduce((sum, c) => sum + c.weeklySalary, 0n);
                const season = await client.prisma.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } });
                const awards = await client.prisma.dreemyeconomy_salary_awards.findMany({
                    where: { clubName: club.name, status: { in: ["active", "pending"] } },
                });
                const activeBonus = awards.filter((a) => a.status === "active").reduce((sum, a) => sum + a.amount, 0n);
                const pendingBonus = awards.filter((a) => a.status === "pending").reduce((sum, a) => sum + a.amount, 0n);
                const details = club.ownerId === userId || isAdminInteraction(interaction);
                let description = `Transferências: **${formatMoney(budget.transferBalance)}**\nTeto semanal: **${formatMoney(budget.weeklyWageCap)}**\nFolha contratada: **${formatMoney(committed)}**\nDisponível por semana: **${formatMoney(budget.weeklyWageCap - committed)}**\nDespesa anual reservada: **${formatMoney(budget.expenseReserve)}**\nTemporada: ${season?.name ?? "nenhuma"} · janela ${season?.windowOpen ? "aberta" : "fechada"}`;
                if (activeBonus > 0n)
                    description += `\nBônus incluído no teto: **+${formatMoney(activeBonus)}/semana**, até encerrar a temporada financeira atual.`;
                if (pendingBonus > 0n) description += `\nReservado para a próxima temporada: **+${formatMoney(pendingBonus)}/semana**.`;
                if (details) {
                    description += `\n\nContratos:\n${contracts.map((c) => `<@${c.discordId}> · ${formatMoney(c.weeklySalary)}/semana`).join("\n") || "Nenhum contrato vigente."}`;
                    const entries = await client.prisma.dreemyeconomy_ledger.findMany({
                        where: { account: `club:${club.name}` },
                        orderBy: { createdAt: "desc" },
                        take: 8,
                    });
                    description += `\n\nÚltimos lançamentos:\n${entries.map((e) => `${e.kind} · ${formatMoney(e.amount)} · ${e.createdAt.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`).join("\n")}`;
                }
                const own = contracts.find((c) => c.discordId === userId);
                if (!details && own) description += `\nSeu contrato: **${formatMoney(own.weeklySalary)}/semana**.`;
                embed.setDescription(description.slice(0, 4096));
            }
            return interaction.editReply({ embeds: [embed], files });
        } catch (error) {
            return replyError(interaction, error instanceof Error ? error.message : "Não foi possível concluir a ação.");
        }
    }
}
