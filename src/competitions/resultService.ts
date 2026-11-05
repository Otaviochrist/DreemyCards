/**
 * Fachada de domínio: resultados, encerramento de edições e ajustes de premiação.
 */
import type { PrismaClient } from "@prisma/client";
import type { StaffActor } from "./config";
import { adjustPrize } from "./settlement";

export { closeEdition } from "./service";
export { adjustPrize, staffResult } from "./settlement";

const SIGNED_AMOUNT = /^-?\d{1,15}$/;

/** Ajuste de prêmio recebendo o valor assinado em texto, como vem do formulário da staff. */
export async function adjustPrizeFromText(
    db: PrismaClient,
    actor: StaffActor,
    id: string,
    clubName: string,
    rawAmount: string,
    reason: string,
    reference: string,
) {
    if (!SIGNED_AMOUNT.test(rawAmount)) throw new Error("Valor assinado inválido.");
    return adjustPrize(db, actor, id, clubName, BigInt(rawAmount), reason, reference);
}
