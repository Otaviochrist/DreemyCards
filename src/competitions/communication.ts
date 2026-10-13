import type { Tx } from "../economy/wallet";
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
