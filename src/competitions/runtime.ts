import type { APIEmbed } from "discord.js";
import { createHash } from "node:crypto";
import type DreemyClient from "../client";
import { json } from "./config";
import { advanceCompetition, recoverCompetitionDefense } from "./live";
import { preseasonRoundNotice } from "./playerPanel";
import { tablePayload } from "./ui";
import { contractNoticePayload, readContractNotice } from "../rp/clubOfferUi";
import { offerById } from "../rp/clubService";
const started = new WeakSet<DreemyClient>();
export function startCompetitions(client: DreemyClient) {
    if (started.has(client)) return;
    started.add(client);
    let busy = false;
    const tick = async () => {
        if (busy) return;
        busy = true;
        try {
            const pending = await client.prisma.dreemycompetitions_fixtures.findMany({ where: { status: "live" }, take: 100 });
            for (const fixture of pending) {
                const match = await client.prisma.dreemyrp_street_matches.findUnique({ where: { competitionFixtureId: fixture.uuid } });
                if (match) {
                    await recoverCompetitionDefense(client, match.uuid);
                    await advanceCompetition(client, match.uuid);
                }
            }
            const lobbies = await client.prisma.dreemycompetitions_fixtures.findMany({
                where: { status: "lobby", readyDeadline: { lt: new Date() } },
                take: 100,
            });
            for (const fixture of lobbies) {
                const changed = await client.prisma.dreemycompetitions_fixtures.updateMany({
                    where: { uuid: fixture.uuid, status: "lobby", readyDeadline: fixture.readyDeadline },
                    data: { status: "scheduled", readyDeadline: null, lineup: json({}) },
                });
                if (changed.count) {
                    const e = await client.prisma.dreemycompetitions_editions.findUniqueOrThrow({ where: { uuid: fixture.editionId } });
                    await client.prisma.dreemycompetitions_outbox.upsert({
                        where: { sourceKey: `lobby.expired:${fixture.uuid}:${fixture.readyDeadline!.toISOString()}` },
                        create: {
                            sourceKey: `lobby.expired:${fixture.uuid}:${fixture.readyDeadline!.toISOString()}`,
                            channelId: e.channelId,
                            payload: {
                                content: `Prontidão do jogo \`${fixture.uuid}\` expirou. Capitães podem confirmar novamente; staff decide remarcação/W.O.`,
                            },
                        },
                        update: {},
                    });
                }
            }
            await client.prisma.dreemycompetitions_outbox.updateMany({
                where: { status: "processing", OR: [{ claimedAt: { lt: new Date(Date.now() - 5 * 60_000) } }, { claimedAt: null }] },
                data: { status: "pending", claimedAt: null },
            });
            const messages = await client.prisma.dreemycompetitions_outbox.findMany({
                where: { status: "pending" },
                orderBy: { createdAt: "asc" },
                take: 12,
            });
            for (const item of messages) {
                const claimed = await client.prisma.dreemycompetitions_outbox.updateMany({
                    where: { uuid: item.uuid, status: "pending" },
                    data: { status: "processing", claimedAt: new Date() },
                });
                if (!claimed.count) continue;
                try {
                    const channel = await client.channels.fetch(item.channelId);
                    if (!channel?.isSendable()) throw new Error("Canal de competição indisponível.");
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
                    let messageId: string | null = null;
                    if (payload.type === "table" && payload.editionId) {
                        const newer = await client.prisma.dreemycompetitions_outbox.findFirst({
                            where: {
                                status: "pending",
                                AND: [
                                    { payload: { path: ["editionId"], equals: payload.editionId } },
                                    { payload: { path: ["type"], equals: "table" } },
                                ],
                                createdAt: { gt: item.createdAt },
                            },
                            orderBy: { createdAt: "desc" },
                        });
                        if (newer) {
                            await client.prisma.dreemycompetitions_outbox.update({
                                where: { uuid: item.uuid },
                                data: { status: "sent", sentAt: new Date() },
                            });
                            continue;
                        }
                        const e = await client.prisma.dreemycompetitions_editions.findUniqueOrThrow({ where: { uuid: payload.editionId } });
                        if (e.status !== "draft") {
                            const table = await tablePayload(client, e.uuid, e.guildId),
                                old =
                                    e.messageId && "messages" in channel
                                        ? await channel.messages.fetch(e.messageId).catch(() => null)
                                        : null;
                            const message = old
                                ? await old.edit(table)
                                : await channel.send({
                                      ...table,
                                      allowedMentions: { parse: [] },
                                      nonce: createHash("sha256").update(`table:${e.uuid}`).digest("hex").slice(0, 24),
                                      enforceNonce: true,
                                  });
                            messageId = message.id;
                            await client.prisma.dreemycompetitions_editions.update({ where: { uuid: e.uuid }, data: { messageId } });
                        }
                    } else if (payload.type === "club-contract") {
                        const notice = readContractNotice(item.payload);
                        if (!notice) throw new Error("Dados do aviso de contratação inválidos.");
                        const offer = notice.stage === "accepted" ? null : await offerById(client.prisma, notice.offerId);
                        const interactive =
                            offer?.status === "pending" && offer.revision === notice.revision && offer.expiresAt > new Date();
                        const message = await channel.send({
                            ...contractNoticePayload(notice, interactive),
                            allowedMentions: { parse: [] },
                            nonce,
                            enforceNonce: true,
                        });
                        messageId = message.id;
                    } else if (payload.type === "preseason-round" && payload.editionId && payload.actorId && payload.round) {
                        const edition = await client.prisma.dreemycompetitions_editions.findUniqueOrThrow({
                            where: { uuid: payload.editionId },
                        });
                        const banner = await preseasonRoundNotice(
                            client,
                            edition,
                            payload.actorId,
                            payload.round,
                            Boolean(payload.results),
                        );
                        const message = await channel.send({
                            embeds: banner.embeds,
                            files: banner.files,
                            components: banner.components,
                            allowedMentions: banner.allowedMentions,
                            content: payload.results ? payload.content?.slice(0, 1900) : payload.content?.split("\n")[0],
                            nonce,
                            enforceNonce: true,
                        });
                        messageId = message.id;
                    } else {
                        const message = await channel.send({
                            content: payload.embeds?.length ? undefined : payload.content?.slice(0, 1900) || "Atualização da competição.",
                            embeds: payload.embeds,
                            allowedMentions: { parse: [] },
                            nonce,
                            enforceNonce: true,
                        });
                        messageId = message.id;
                    }
                    await client.prisma.dreemycompetitions_outbox.update({
                        where: { uuid: item.uuid },
                        data: { status: "sent", messageId, sentAt: new Date() },
                    });
                } catch (error) {
                    await client.prisma.dreemycompetitions_outbox.update({
                        where: { uuid: item.uuid },
                        data: { status: "pending", claimedAt: null },
                    });
                    console.error(
                        "[competições] Aviso pendente; nova tentativa no próximo ciclo:",
                        error instanceof Error ? error.message : error,
                    );
                }
            }
        } catch (error) {
            console.error("[competições] Ciclo interrompido; tentará novamente:", error instanceof Error ? error.message : error);
        } finally {
            busy = false;
        }
    };
    void tick();
    setInterval(() => void tick(), 15_000).unref();
}
