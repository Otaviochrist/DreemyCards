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

export async function processLoans(db: PrismaClient, now = new Date()): Promise<void> {
    const due = await db.dreemyeconomy_loans.findMany({
        where: { returnedAt: null, endsAt: { lte: now } },
        orderBy: { endsAt: "asc" },
        select: { uuid: true },
    });
    for (const { uuid } of due)
        await financialTransaction(db, async (tx) => {
            const loan = await tx.dreemyeconomy_loans.findUnique({ where: { uuid } });
            if (!loan || loan.returnedAt || loan.endsAt > now) return;
            const member = await tx.dreemyrp_members.findUnique({ where: { uuid: loan.borrowerMemberId } });
            if (!member || member.leftAt || member.clubId !== loan.borrowerClubId || member.discordId !== loan.discordId)
                throw new Error(`Vínculo de empréstimo inconsistente: ${uuid}.`);
            const origin = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: loan.originClubId } });
            if (!origin.ownerId) throw new Error(`Clube de origem sem gestão no empréstimo ${uuid}.`);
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
