import type { Tx } from "./wallet";
import { ledger } from "./wallet";

export async function activateSalaryAwards(tx: Tx, seasonId: string, actorId: string) {
    const pending = await tx.dreemyeconomy_salary_awards.findMany({ where: { status: "pending" }, orderBy: { createdAt: "asc" } });
    for (const award of pending) {
        await tx.dreemyeconomy_clubs.update({ where: { clubName: award.clubName }, data: { weeklyWageCap: { increment: award.amount } } });
        await tx.dreemyeconomy_salary_awards.update({ where: { uuid: award.uuid }, data: { status: "active", seasonId } });
        await ledger(
            tx,
            "salary.award.activate",
            `club:${award.clubName}`,
            award.amount,
            actorId,
            { seasonId, editionId: award.editionId },
            `salary.award.activate:${award.uuid}`,
        );
    }
}
export async function expireSalaryAwards(tx: Tx, seasonId: string, actorId: string) {
    const awards = await tx.dreemyeconomy_salary_awards.findMany({ where: { status: "active", seasonId } });
    for (const award of awards) {
        const budget = await tx.dreemyeconomy_clubs.findUniqueOrThrow({ where: { clubName: award.clubName } });
        if (budget.weeklyWageCap < award.amount) throw new Error("Teto salarial inconsistente; confira os bônus antes de encerrar.");
        await tx.dreemyeconomy_clubs.update({ where: { clubName: award.clubName }, data: { weeklyWageCap: { decrement: award.amount } } });
        await tx.dreemyeconomy_salary_awards.update({ where: { uuid: award.uuid }, data: { status: "expired" } });
        await ledger(
            tx,
            "salary.award.expire",
            `club:${award.clubName}`,
            -award.amount,
            actorId,
            { seasonId, editionId: award.editionId },
            `salary.award.expire:${award.uuid}`,
        );
    }
}
