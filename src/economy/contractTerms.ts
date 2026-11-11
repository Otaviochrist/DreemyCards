import type { Prisma, dreemyeconomy_offers } from "@prisma/client";

export const CONTRACT_SALARY_MAX = 60_000n;
export const TRANSFER_FEE_MAX = 20_000_000n;
export type MarketKind = "contract" | "transfer" | "loan" | "release";
export type MarketTerms = {
    salary: bigint;
    shirtNumber: number;
    releaseClause?: bigint | null;
    fee?: bigint;
    loanMonths?: number;
    borrowerShare?: number;
};

export function loanWages(salary: bigint, share: number) {
    const borrower = (salary * BigInt(share)) / 100n;
    return { borrower, origin: salary - borrower };
}

export function offerApproval(offer: dreemyeconomy_offers, actorId: string) {
    if (actorId === offer.discordId) return offer.playerAccepted;
    if (actorId === offer.proposedBy) return offer.buyerAccepted ?? true;
    if (actorId === offer.sellerOwnerId && offer.kind !== "release") return offer.sellerAccepted;
    return null;
}

export function validateContractTerms(salary: bigint, shirt: number, releaseClause?: bigint | null): void {
    if (salary < 0n || salary > CONTRACT_SALARY_MAX) throw new Error("Informe um salário semanal de R$ 0 a R$ 60.000.");
    if (!Number.isInteger(shirt) || shirt < 1 || shirt > 99) throw new Error("Informe um número de camisa entre 1 e 99.");
    if (releaseClause != null && (releaseClause < 1n || releaseClause > TRANSFER_FEE_MAX))
        throw new Error("Informe uma multa de R$ 1 a R$ 20.000.000 ou deixe em branco.");
}

export function contractEndAfterMonths(start: Date, months: number): Date {
    const end = new Date(start);
    const targetMonth = (start.getUTCMonth() + months) % 12;
    end.setUTCMonth(end.getUTCMonth() + months);
    if (end.getUTCMonth() !== targetMonth) end.setUTCDate(0);
    return end;
}

export function annualContractEnd(start: Date): Date {
    return contractEndAfterMonths(start, 12);
}

export function validContractInSeason(seasonId: string, at: Date): Prisma.dreemyeconomy_contractsWhereInput {
    return { OR: [{ seasonId, validUntil: null }, { validUntil: { gt: at } }] };
}

export function activeContract(at = new Date()): Prisma.dreemyeconomy_contractsWhereInput {
    return { endedAt: null, OR: [{ validUntil: null }, { validUntil: { gt: at } }] };
}
