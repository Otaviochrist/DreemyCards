import type { Prisma } from "@prisma/client";

export const CONTRACT_SALARY_MAX = 60_000n;

export function validateContractTerms(salary: bigint, shirt: number): void {
    if (salary < 0n || salary > CONTRACT_SALARY_MAX) throw new Error("Informe um salário semanal de R$ 0 a R$ 60.000.");
    if (!Number.isInteger(shirt) || shirt < 1 || shirt > 99) throw new Error("Informe um número de camisa entre 1 e 99.");
}

export function annualContractEnd(start: Date): Date {
    const end = new Date(start);
    end.setUTCFullYear(end.getUTCFullYear() + 1);
    if (end.getUTCMonth() !== start.getUTCMonth()) end.setUTCDate(0);
    return end;
}

export function validContractInSeason(seasonId: string, at: Date): Prisma.dreemyeconomy_contractsWhereInput {
    return { OR: [{ seasonId, validUntil: null }, { validUntil: { gt: at } }] };
}

export function activeContract(at = new Date()): Prisma.dreemyeconomy_contractsWhereInput {
    return { endedAt: null, OR: [{ validUntil: null }, { validUntil: { gt: at } }] };
}
