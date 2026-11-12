import type { PrismaClient } from "@prisma/client";
import { queue } from "../competitions/service";
import { queuePlayerRoles } from "../rp/playerRoles";
import { financialTransaction, ledger, type Tx } from "./wallet";

export function openLoan(tx: Tx, discordId: string) {
    return tx.dreemyeconomy_loans.findFirst({ where: { discordId, returnedAt: null } });
}

export async function requireNoLoan(tx: Tx, discordId: string): Promise<void> {
    if (await openLoan(tx, discordId)) throw new Error("O jogador está emprestado e precisa retornar ao clube de origem primeiro.");
}

/** Registro de empréstimo que não fecha com vínculo, contrato ou clube. Só a staff resolve; repetir não adianta. */
export class LoanInconsistencyError extends Error {}

/** Tolerância antes de mostrar à staff um empréstimo vencido: o agendador roda a cada minuto. */
const OVERDUE_GRACE_MS = 5 * 60_000;
const reported = new Set<string>();

/** Registra a pendência uma vez por processo: log e trilha de auditoria. O ciclo seguinte tenta de novo em silêncio. */
async function reportBlockedLoan(db: PrismaClient, loanId: string, discordId: string | null, reason: string): Promise<void> {
    if (reported.has(loanId)) return;
    if (reported.size >= 500) reported.clear();
    reported.add(loanId);
    console.error(`[economia] Empréstimo ${loanId} não pôde ser encerrado e ficou pendente para a staff: ${reason}`);
    try {
        await db.dreemycards_audit.create({
            data: { actorId: "system", action: "loan.blocked", targetId: discordId, details: { loanId, reason } },
        });
    } catch (error) {
        console.error("[economia] Não foi possível registrar a pendência do empréstimo na auditoria:", error);
    }
}

/** Empréstimos vencidos que continuam abertos; aparecem no relatório econômico do /admin. */
export function overdueLoans(db: PrismaClient, now = new Date()) {
    return db.dreemyeconomy_loans.findMany({
        where: { returnedAt: null, endsAt: { lte: new Date(now.getTime() - OVERDUE_GRACE_MS) } },
        orderBy: { endsAt: "asc" },
        take: 10,
        select: { uuid: true, discordId: true, endsAt: true },
    });
}

/**
 * Encerra os empréstimos vencidos. Um registro inconsistente fica pendente e não impede os demais nem a folha;
 * erro de banco continua interrompendo o ciclo, que é repetido no minuto seguinte.
 * Devolve os identificadores dos empréstimos que ficaram pendentes.
 */
export async function processLoans(db: PrismaClient, now = new Date()): Promise<string[]> {
    const blocked: string[] = [];
    const due = await db.dreemyeconomy_loans.findMany({
        where: { returnedAt: null, endsAt: { lte: now } },
        orderBy: { endsAt: "asc" },
        select: { uuid: true, discordId: true },
    });
    for (const { uuid, discordId } of due) {
        try {
            await returnLoan(db, uuid, now);
        } catch (error) {
            if (!(error instanceof LoanInconsistencyError)) throw error;
            blocked.push(uuid);
            await reportBlockedLoan(db, uuid, discordId, error.message);
        }
    }
    return blocked;
}

function returnLoan(db: PrismaClient, uuid: string, now: Date): Promise<void> {
    return financialTransaction(db, async (tx) => {
        const loan = await tx.dreemyeconomy_loans.findUnique({ where: { uuid } });
        if (!loan || loan.returnedAt || loan.endsAt > now) return;
        const member = await tx.dreemyrp_members.findUnique({ where: { uuid: loan.borrowerMemberId } });
        if (!member || member.leftAt || member.clubId !== loan.borrowerClubId || member.discordId !== loan.discordId)
            throw new LoanInconsistencyError(`Vínculo de empréstimo inconsistente: ${uuid}.`);
        const origin = await tx.dreemyrp_clubs.findUnique({ where: { uuid: loan.originClubId } });
        if (!origin) throw new LoanInconsistencyError(`Clube de origem não encontrado no empréstimo ${uuid}.`);
        if (!origin.ownerId) throw new LoanInconsistencyError(`Clube de origem sem gestão no empréstimo ${uuid}.`);
        await tx.dreemyrp_members.update({ where: { uuid: member.uuid }, data: { leftAt: loan.endsAt } });
        await tx.dreemyrp_members.create({
            data: { clubId: origin.uuid, discordId: loan.discordId, sheetId: loan.sheetId, joinedAt: loan.endsAt },
        });
        await tx.dreemyeconomy_contracts.updateMany({
            where: { uuid: loan.borrowerContractId, endedAt: null },
            data: { endedAt: loan.endsAt },
        });
        await tx.dreemyeconomy_loans.update({ where: { uuid }, data: { returnedAt: loan.endsAt } });
        await ledger(tx, "loan.return", `user:${loan.discordId}`, 0n, undefined, { loanId: uuid }, `loan.return:${uuid}`);
        await queuePlayerRoles(tx, loan.guildId, loan.discordId);
        if (loan.channelId)
            await queue(tx, `loan.return:${uuid}`, loan.channelId, {
                content: `**Empréstimo encerrado** · <@${loan.discordId}> retornou ao **${origin.name}**.`,
            });
    });
}
