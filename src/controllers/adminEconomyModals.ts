import { EmbedBuilder } from "discord.js";
import { grantClub, openSeason, setTransferWindow } from "../economy/clubs";
import { overdueLoans } from "../economy/loans";
import { financialTransaction, moveWallet } from "../economy/wallet";
import { ADMIN_MONEY_MAX } from "../config/economy";
import { audit } from "../security/audit";
import { isDiscordSnowflake } from "../security/authorization";
import { COLORS, formatMoney } from "../ui/theme";
import { createConfirmation, confirmRow, parseAddRemove } from "./adminConfirmations";
import { ADMIN_CONFIRM_PREFIX, ADMIN_CANCEL_PREFIX } from "./adminUi";
import type { AdminModalHandler } from "./adminModalContext";

export const ECONOMY_MODALS: Record<string, AdminModalHandler> = {
    economia_temporada: async ({ client, interaction, actorId, field, done, fail }) => {
        const operation = field("acao").toLowerCase();
        if (operation === "abrir") {
            const name = field("nome");
            if (!name || name.length > 80) return fail("Informe nome de até 80 caracteres.");
            const season = await openSeason(client.prisma, actorId, name);
            return done(
                `Temporada ${season.name} aberta. Próxima folha: ${season.nextPayrollAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}. A janela começa fechada.`,
            );
        }
        if (operation !== "encerrar") return fail("Use abrir ou encerrar.");
        const season = await client.prisma.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } });
        if (!season) return fail("Não há temporada aberta.");
        const token = createConfirmation(actorId, { kind: "seasonClose", seasonId: season.uuid });
        await interaction.editReply({
            content: `Encerrar **${season.name}**? Isso paga folhas vencidas, encerra contratos por temporada e liquida despesas reservadas. Os contratos anuais mantêm o vencimento acordado.`,
            components: [confirmRow(`${ADMIN_CONFIRM_PREFIX}${token}`, `${ADMIN_CANCEL_PREFIX}${token}`)],
        });
        return;
    },
    economia_janela: async ({ client, actorId, field, done, fail }) => {
        const operation = field("acao").toLowerCase();
        if (!["abrir", "fechar"].includes(operation)) return fail("Use abrir ou fechar.");
        await setTransferWindow(client.prisma, actorId, operation === "abrir");
        return done(`Janela ${operation === "abrir" ? "aberta" : "fechada"}.`);
    },
    economia_aporte: async ({ client, actorId, field, done, fail }) => {
        const raw = field("quantidade");
        if (!/^\d+$/.test(raw) || BigInt(raw) < 1n || BigInt(raw) > BigInt(ADMIN_MONEY_MAX))
            return fail("Valor inválido ou acima do limite administrativo.");
        await grantClub(client.prisma, actorId, field("clube"), BigInt(raw), field("motivo"));
        return done(`Aporte de ${formatMoney(BigInt(raw))} registrado.`);
    },
    economia_relatorio: async ({ client, interaction, field, fail }) => {
        const id = field("usuario");
        const club = field("clube");
        if (id && !isDiscordSnowflake(id)) return fail("ID de usuário inválido.");
        const account = id ? `user:${id}` : club ? `club:${club}` : undefined;
        const [wallets, budgets, issuance, spending, salaries, season, entries, overdue] = await Promise.all([
            client.prisma.dreemyeconomy_wallets.aggregate({ _sum: { balance: true }, _count: true }),
            client.prisma.dreemyeconomy_clubs.aggregate({ _sum: { transferBalance: true, expenseReserve: true, weeklyWageCap: true } }),
            client.prisma.dreemyeconomy_ledger.aggregate({
                where: { account: { startsWith: "user:" }, amount: { gt: 0n } },
                _sum: { amount: true },
            }),
            client.prisma.dreemyeconomy_ledger.aggregate({
                where: { account: { startsWith: "user:" }, amount: { lt: 0n } },
                _sum: { amount: true },
            }),
            client.prisma.dreemyeconomy_ledger.aggregate({
                where: { kind: "salary", createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } },
                _sum: { amount: true },
            }),
            client.prisma.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } }),
            client.prisma.dreemyeconomy_ledger.findMany({
                where: account ? { account } : {},
                orderBy: { createdAt: "desc" },
                take: 12,
            }),
            overdueLoans(client.prisma),
        ]);
        // Empréstimo vencido que o agendador não conseguiu encerrar: a folha segue, mas o jogador depende de reparo manual.
        const pending = overdue.length
            ? `⚠️ Empréstimos vencidos sem retorno (${overdue.length}${overdue.length === 10 ? "+" : ""}): ${overdue.map((loan) => `<@${loan.discordId}> \`${loan.uuid}\``).join(", ")}\n`
            : "";
        const text = `${pending}Temporada: ${season?.name ?? "nenhuma"}\nCarteiras: ${wallets._count} · circulação pessoal ${formatMoney(wallets._sum.balance ?? 0n)}\nEntradas pessoais: ${formatMoney(issuance._sum.amount ?? 0n)} · gastos: ${formatMoney(-(spending._sum.amount ?? 0n))}\nSalários emitidos nos últimos 7 dias: ${formatMoney(salaries._sum.amount ?? 0n)} (inclui recuperação de folhas atrasadas)\nClubes: ${formatMoney(budgets._sum.transferBalance ?? 0n)} · reserva de despesas ${formatMoney(budgets._sum.expenseReserve ?? 0n)}\nTetos salariais somados: ${formatMoney(budgets._sum.weeklyWageCap ?? 0n)}/semana\n\n${entries.map((e) => `${e.account} · ${e.kind} · ${formatMoney(e.amount)}\n${JSON.stringify(e.details).slice(0, 150)}`).join("\n")}`;
        await interaction.editReply({
            embeds: [new EmbedBuilder().setTitle("Relatório econômico").setColor(COLORS.brand).setDescription(text.slice(0, 4096))],
        });
        return;
    },
    money: async ({ client, actorId, field, done, fail }) => {
        const targetId = field("usuario");
        if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
        const add = parseAddRemove(field("acao"));
        if (add === null) return fail("Ação inválida: use adicionar ou remover.");
        const amountRaw = field("quantidade");
        if (!/^\d+$/.test(amountRaw)) return fail("Quantidade inválida.");
        const amount = BigInt(amountRaw);
        if (amount < 1n || amount > BigInt(ADMIN_MONEY_MAX)) return fail(`Quantidade fora do limite (1 a ${ADMIN_MONEY_MAX}).`);
        const reason = field("motivo");
        if (!reason) return fail("Informe o motivo do ajuste.");
        await financialTransaction(client.prisma, (tx) =>
            moveWallet(tx, targetId, add ? amount : -amount, "admin.money", actorId, { reason }),
        );
        await audit(client, { actorId, action: `money.${add ? "add" : "remove"}`, targetId, details: { amount } });
        return done(`${add ? "Adicionado" : "Removido"} ${formatMoney(amount)}.`);
    },
};
