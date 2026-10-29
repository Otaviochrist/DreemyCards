import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type DreemyClient from "../client";
import { safeRpMentions } from "../security/rpMentions";
import { rpActionMessage } from "./actionUi";
import { oppositionAttr } from "./streetEngine";
import { defenseButtons, settleIfOverdue } from "./streetPlay";
import { streetStateOf } from "./streetMatch";
import type { StreetMatchState } from "./types";

const claimMs = 3 * 60_000;
export const botDeliveryReference = (id: string): string =>
    `Lance · ${createHash("sha256").update(id).digest("hex").slice(0, 12).toUpperCase()}`;
/** Deliver a persisted action, never call the engine again to recover an announcement. */
export async function publishBotDelivery(client: DreemyClient, uuid: string): Promise<boolean> {
    const model = client.prisma.dreemyrp_street_matches;
    let token: string | undefined, deliveryId: string | undefined;
    const save = (updatedAt: Date, state: StreetMatchState, status: string) =>
        model.updateMany({ where: { uuid, updatedAt, status }, data: { state: state as unknown as Prisma.InputJsonValue } });
    try {
        const row = await model.findUnique({ where: { uuid } });
        const state = row ? streetStateOf(row) : null,
            delivery = state?.botDelivery;
        if (!row || !state || !["live", "done"].includes(row.status) || delivery?.status !== "pending" || delivery.nextAt > Date.now())
            return false;
        if (delivery.claim && Date.now() - delivery.claim.at < claimMs) return false;
        token = randomUUID();
        deliveryId = delivery.id;
        delivery.claim = { token, at: Date.now() };
        delivery.attempts++;
        if (!(await save(row.updatedAt, state, row.status)).count) return false;
        const channel = row.channelId ? await client.channels.fetch(row.channelId) : null;
        if (!channel?.isSendable()) throw new Error("Canal do lance automático indisponível.");
        const reference = botDeliveryReference(delivery.id);
        let previous: { id: string } | undefined;
        if (delivery.attempts > 1 && "messages" in channel) {
            let before: string | undefined;
            for (let batch = 0; batch < 10; batch++) {
                const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
                previous = messages.find(
                    (message) => message.author.id === client.user?.id && message.embeds.some((embed) => embed.footer?.text === reference),
                );
                if (previous || messages.size < 100 || messages.last()!.createdTimestamp < delivery.createdAt) break;
                before = messages.last()!.id;
                if (batch === 9) throw new Error("Histórico extenso: revise o anúncio antes de repetir o envio.");
            }
        }
        const current = await model.findUnique({ where: { uuid } }),
            latest = current ? streetStateOf(current) : null;
        if (
            !current ||
            !latest ||
            !["live", "done"].includes(current.status) ||
            latest.botDelivery?.id !== delivery.id ||
            latest.botDelivery.claim?.token !== token
        )
            return false;
        const samePending = latest.pendingAction && latest.pendingSince === delivery.pendingSince;
        const payload = rpActionMessage(delivery.text);
        for (const embed of payload.embeds) embed.setFooter({ text: reference });
        const message =
            previous ??
            (await channel.send({
                ...payload,
                components: samePending
                    ? [
                          defenseButtons(
                              uuid,
                              oppositionAttr(latest.pendingAction!.action) ?? undefined,
                              latest.pendingAction!.action.kind === "shot",
                          ),
                      ]
                    : [],
                allowedMentions: safeRpMentions(samePending ? latest.pendingControllerId : null),
                nonce: createHash("sha256").update(`bot:${uuid}:${delivery.id}`).digest("hex").slice(0, 24),
                enforceNonce: true,
            }));
        for (let attempt = 0; attempt < 5; attempt++) {
            const current = await model.findUnique({ where: { uuid } }),
                latest = current ? streetStateOf(current) : null;
            if (!current || !latest || latest.botDelivery?.id !== delivery.id || latest.botDelivery.claim?.token !== token) return false;
            latest.botDelivery.status = "sent";
            latest.botDelivery.messageId = message.id;
            delete latest.botDelivery.claim;
            delete latest.botDelivery.error;
            if (latest.pendingAction && latest.pendingSince === delivery.pendingSince) {
                latest.pendingAction.messageId = message.id;
                latest.pendingAction.channelId = row.channelId!;
                latest.pendingSince = Date.now();
                latest.rolloverOffered = false;
            }
            if (!(await save(current.updatedAt, latest, current.status)).count) continue;
            await settleIfOverdue(client, { ...current, state: latest as unknown as Prisma.JsonValue });
            return true;
        }
        return false;
    } catch (error) {
        if (token && deliveryId)
            for (let attempt = 0; attempt < 3; attempt++) {
                const current = await model.findUnique({ where: { uuid } }),
                    latest = current ? streetStateOf(current) : null;
                if (!current || !latest || latest.botDelivery?.id !== deliveryId || latest.botDelivery.claim?.token !== token) break;
                latest.botDelivery.error = (error instanceof Error ? error.message : "Falha na entrega").slice(0, 250);
                latest.botDelivery.nextAt = Date.now() + Math.min(300000, 5000 * 2 ** Math.min(latest.botDelivery.attempts, 6));
                delete latest.botDelivery.claim;
                if ((await save(current.updatedAt, latest, current.status)).count) break;
            }
        console.error("[amistoso] Anúncio pendente; haverá nova tentativa:", error instanceof Error ? error.message : error);
        return false;
    }
}
