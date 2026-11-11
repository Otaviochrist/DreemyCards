import type { Tx } from "../economy/wallet";
import type { dreemyeconomy_offers } from "@prisma/client";
import { queue } from "./service";
/** Avisos públicos sem valores financeiros; contratos completos continuam restritos às partes/staff. */
export async function clubNotice(tx: Tx, clubIds: string[], key: string, content: string) {
    const participants = await tx.dreemycompetitions_participants.findMany({
        where: { clubId: { in: clubIds } },
        select: { editionId: true },
    });
    const editions = await tx.dreemycompetitions_editions.findMany({
        where: {
            uuid: { in: participants.map((p) => p.editionId) },
            status: { in: ["open", "closed"] },
            negotiationChannelId: { not: null },
        },
        select: { negotiationChannelId: true },
    });
    for (const channelId of new Set(editions.map((e) => e.negotiationChannelId!)))
        await queue(tx, `negotiation:${key}:${channelId}`, channelId, { content });
}

export async function contractNotice(
    tx: Tx,
    offer: dreemyeconomy_offers,
    clubName: string,
    stage: "offered" | "countered" | "accepted",
    validUntil?: Date,
) {
    if (!offer.channelId || offer.shirtNumber == null) return;
    await queue(tx, `club-contract:${offer.uuid}:${offer.revision}:${stage}`, offer.channelId, {
        type: "club-contract",
        offerId: offer.uuid,
        revision: offer.revision,
        stage,
        clubName,
        playerId: offer.discordId,
        salary: offer.weeklySalary.toString(),
        shirtNumber: offer.shirtNumber,
        kind: offer.kind,
        fee: offer.fee.toString(),
        releaseClause: offer.releaseClause?.toString() ?? null,
        loanMonths: offer.loanMonths,
        borrowerShare: offer.borrowerShare,
        expiresAt: offer.expiresAt.toISOString(),
        validUntil: validUntil?.toISOString() ?? null,
    });
}
