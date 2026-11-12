import type { APIEmbed } from "discord.js";
import type { dreemycompetitions_outbox } from "@prisma/client";
import { createHash } from "node:crypto";
import type DreemyClient from "../client";
import { preseasonRoundNotice } from "./playerPanel";
import { tablePayload } from "./ui";
import { contractNoticePayload, readContractNotice } from "../rp/clubOfferUi";
import { offerById } from "../rp/clubService";

/** Avisos tentados por ciclo do worker. */
export const OUTBOX_BATCH = 12;
/** Tentativas (reivindicações) antes de descartar um aviso que só falha de forma transitória. */
export const OUTBOX_MAX_ATTEMPTS = 8;
/** Tempo máximo de uma entrega; depois disso o aviso volta para a fila com espera. */
export const OUTBOX_DELIVERY_TIMEOUT_MS = 20_000;
/** Um aviso em `processing` há mais tempo que isso foi abandonado (queda do processo). */
export const OUTBOX_STALE_MS = 5 * 60_000;
const BACKOFF_BASE_MS = 30_000;
const BACKOFF_CAP_MS = 30 * 60_000;
const ERROR_TEXT_MAX = 300;

/** Erro sem conserto por nova tentativa: o aviso é descartado na hora. */
export class PermanentDeliveryError extends Error {
    constructor(
        message: string,
        /** Verdadeiro quando o problema é do canal, e não do aviso: todos os avisos do canal são descartados. */
        readonly channelWide = false,
    ) {
        super(message);
        this.name = "PermanentDeliveryError";
    }
}

/** Códigos da API do Discord que tornam o canal inteiro inalcançável. */
const CHANNEL_GONE_CODES = new Set([
    10003, // Unknown Channel
    10004, // Unknown Guild
    50001, // Missing Access
    50013, // Missing Permissions
]);

export type DeliveryFailure = { permanent: boolean; channelWide: boolean; reason: string };

function errorCode(error: unknown): unknown {
    return typeof error === "object" && error !== null && "code" in error ? (error as { code: unknown }).code : undefined;
}

export function classifyDeliveryError(error: unknown): DeliveryFailure {
    const reason = (error instanceof Error ? error.message : String(error)).slice(0, ERROR_TEXT_MAX);
    if (error instanceof PermanentDeliveryError) return { permanent: true, channelWide: error.channelWide, reason };
    const code = errorCode(error);
    if (typeof code === "number" && CHANNEL_GONE_CODES.has(code)) return { permanent: true, channelWide: true, reason };
    // Registro de origem removido (edição apagada): repetir não muda o resultado.
    if (code === "P2025") return { permanent: true, channelWide: false, reason };
    return { permanent: false, channelWide: false, reason };
}

/** Espera antes da próxima tentativa: 30 s, 1 min, 2 min... até 30 min. `attempts` começa em 1. */
export function retryDelayMs(attempts: number): number {
    return Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
        return await Promise.race([
            work,
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error(`Entrega do aviso excedeu ${ms} ms.`)), ms);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

type Delivery = { messageId: string | null };
export type OutboxDeliver = (client: DreemyClient, item: dreemycompetitions_outbox) => Promise<Delivery>;

/** Envia um aviso ao Discord. Lança `PermanentDeliveryError` quando repetir não adianta. */
export const deliverOutboxItem: OutboxDeliver = async (client, item) => {
    const channel = await client.channels.fetch(item.channelId);
    if (!channel?.isSendable()) throw new PermanentDeliveryError("Canal de competição indisponível.", true);
    const payload = item.payload as {
        type?: string;
        editionId?: string;
        actorId?: string;
        round?: number;
        results?: boolean;
        content?: string;
        embeds?: APIEmbed[];
    };
    const nonce = createHash("sha256").update(item.sourceKey).digest("hex").slice(0, 24);
    if (payload.type === "table" && payload.editionId) {
        const newer = await client.prisma.dreemycompetitions_outbox.findFirst({
            where: {
                status: "pending",
                AND: [{ payload: { path: ["editionId"], equals: payload.editionId } }, { payload: { path: ["type"], equals: "table" } }],
                createdAt: { gt: item.createdAt },
            },
            orderBy: { createdAt: "desc" },
        });
        if (newer) return { messageId: null };
        const e = await client.prisma.dreemycompetitions_editions.findUniqueOrThrow({ where: { uuid: payload.editionId } });
        if (e.status === "draft") return { messageId: null };
        const table = await tablePayload(client, e.uuid, e.guildId),
            old = e.messageId && "messages" in channel ? await channel.messages.fetch(e.messageId).catch(() => null) : null;
        const message = old
            ? await old.edit(table)
            : await channel.send({
                  ...table,
                  allowedMentions: { parse: [] },
                  nonce: createHash("sha256").update(`table:${e.uuid}`).digest("hex").slice(0, 24),
                  enforceNonce: true,
              });
        await client.prisma.dreemycompetitions_editions.update({ where: { uuid: e.uuid }, data: { messageId: message.id } });
        return { messageId: message.id };
    }
    if (payload.type === "club-contract") {
        const notice = readContractNotice(item.payload);
        if (!notice) throw new PermanentDeliveryError("Dados do aviso de contratação inválidos.");
        const offer = notice.stage === "accepted" ? null : await offerById(client.prisma, notice.offerId);
        const interactive = offer?.status === "pending" && offer.revision === notice.revision && offer.expiresAt > new Date();
        const message = await channel.send({
            ...contractNoticePayload(notice, interactive),
            allowedMentions: { parse: [] },
            nonce,
            enforceNonce: true,
        });
        return { messageId: message.id };
    }
    if (payload.type === "preseason-round" && payload.editionId && payload.actorId && payload.round) {
        const edition = await client.prisma.dreemycompetitions_editions.findUniqueOrThrow({ where: { uuid: payload.editionId } });
        const banner = await preseasonRoundNotice(client, edition, payload.actorId, payload.round, Boolean(payload.results));
        const message = await channel.send({
            embeds: banner.embeds,
            files: banner.files,
            components: banner.components,
            allowedMentions: banner.allowedMentions,
            content: payload.results ? payload.content?.slice(0, 1900) : payload.content?.split("\n")[0],
            nonce,
            enforceNonce: true,
        });
        return { messageId: message.id };
    }
    const message = await channel.send({
        content: payload.embeds?.length ? undefined : payload.content?.slice(0, 1900) || "Atualização da competição.",
        embeds: payload.embeds,
        allowedMentions: { parse: [] },
        nonce,
        enforceNonce: true,
    });
    return { messageId: message.id };
};

/**
 * Um ciclo da fila de avisos.
 *
 * - Cada reivindicação conta uma tentativa, então até um aviso que derruba o processo é descartado.
 * - Falha transitória agenda nova tentativa com espera crescente; o aviso sai da frente da fila.
 * - Falha definitiva, ou a oitava tentativa, marca `failed`. A linha fica no banco para a staff
 *   consultar ou reenfileirar (`status = 'pending'`, `attempts = 0`).
 * - A falha de um aviso nunca interrompe os demais.
 */
export async function drainOutbox(
    client: DreemyClient,
    deliver: OutboxDeliver = deliverOutboxItem,
    timeoutMs = OUTBOX_DELIVERY_TIMEOUT_MS,
): Promise<void> {
    const outbox = client.prisma.dreemycompetitions_outbox;
    const stale = { status: "processing", OR: [{ claimedAt: { lt: new Date(Date.now() - OUTBOX_STALE_MS) } }, { claimedAt: null }] };
    const abandoned = await outbox.updateMany({
        where: { ...stale, attempts: { gte: OUTBOX_MAX_ATTEMPTS } },
        data: { status: "failed", claimedAt: null, lastError: "Processamento interrompido repetidas vezes." },
    });
    if (abandoned.count) console.error(`[competições] ${abandoned.count} aviso(s) descartado(s) após interrupções repetidas.`);
    await outbox.updateMany({ where: stale, data: { status: "pending", claimedAt: null } });

    const now = new Date();
    const items = await outbox.findMany({
        where: { status: "pending", nextAttemptAt: { lte: now } },
        orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
        take: OUTBOX_BATCH,
    });
    const deadChannels = new Set<string>();
    for (const item of items) {
        if (deadChannels.has(item.channelId)) continue;
        try {
            const claimed = await outbox.updateMany({
                where: { uuid: item.uuid, status: "pending" },
                data: { status: "processing", claimedAt: new Date(), attempts: { increment: 1 } },
            });
            if (!claimed.count) continue;
            const attempts = item.attempts + 1;
            try {
                const { messageId } = await withTimeout(deliver(client, item), timeoutMs);
                await outbox.update({
                    where: { uuid: item.uuid },
                    data: { status: "sent", messageId, sentAt: new Date(), claimedAt: null, lastError: null },
                });
            } catch (error) {
                const failure = classifyDeliveryError(error);
                const discard = failure.permanent || attempts >= OUTBOX_MAX_ATTEMPTS;
                await outbox.update({
                    where: { uuid: item.uuid },
                    data: discard
                        ? { status: "failed", claimedAt: null, lastError: failure.reason }
                        : {
                              status: "pending",
                              claimedAt: null,
                              lastError: failure.reason,
                              nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts)),
                          },
                });
                if (failure.channelWide) {
                    deadChannels.add(item.channelId);
                    const dropped = await outbox.updateMany({
                        where: { channelId: item.channelId, status: "pending" },
                        data: { status: "failed", lastError: failure.reason },
                    });
                    console.error(
                        `[competições] Canal ${item.channelId} inalcançável; ${dropped.count + 1} aviso(s) descartado(s): ${failure.reason}`,
                    );
                } else if (discard) {
                    console.error(`[competições] Aviso ${item.sourceKey} descartado após ${attempts} tentativa(s): ${failure.reason}`);
                } else {
                    console.error(
                        `[competições] Aviso ${item.sourceKey} falhou (tentativa ${attempts}/${OUTBOX_MAX_ATTEMPTS}); nova tentativa em ${retryDelayMs(attempts) / 1000} s: ${failure.reason}`,
                    );
                }
            }
        } catch (error) {
            // Falha do banco ao reivindicar ou registrar: o aviso fica em `processing` e é recuperado depois.
            console.error(`[competições] Aviso ${item.sourceKey} não pôde ser registrado:`, error instanceof Error ? error.message : error);
        }
    }
}
