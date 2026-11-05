import type { PrismaClient } from "@prisma/client";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { RESPEC_BASE_PRICE, type RpPosition } from "../config/rp";
import { ensureWallet, financialTransaction, moveWallet, type Tx } from "../economy/wallet";
import { initialSheetProgress } from "./store";

export type RespecResult = { ok: true } | { ok: false; cause: string };

/** Preço da redistribuição: a primeira é grátis; depois dobra a cada uso. */
export function respecPrice(respecs: number): bigint {
    if (respecs < 1) return 0n;
    return RESPEC_BASE_PRICE * 2n ** BigInt(respecs - 1);
}

/**
 * Redistribui os dados da ficha para o estado inicial da posição, cobrando o preço
 * da carteira pessoal quando não for a primeira vez. Tudo numa única transação financeira.
 */
export async function respecSheet(db: PrismaClient | Tx, discordId: string): Promise<RespecResult> {
    return financialTransaction(db, async (tx) => {
        const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId } });
        if (!sheet) return { ok: false, cause: "Não há ficha neste Discord." } as const;
        const progress = initialSheetProgress(sheet.position as RpPosition);
        const price = respecPrice(sheet.respecs);
        if (price > 0n) {
            if ((await ensureWallet(tx, discordId)).balance < price) {
                return { ok: false, cause: "Saldo pessoal insuficiente para redistribuir." } as const;
            }
            await moveWallet(tx, discordId, -price, "sheet.respec", discordId);
        }
        await tx.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: {
                dice: progress.dice as unknown as InputJsonValue,
                trained: progress.trained,
                respecs: sheet.respecs + 1,
            },
        });
        return { ok: true } as const;
    });
}
