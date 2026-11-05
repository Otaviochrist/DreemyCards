import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type DreemyClient from "../client";
import { overviewPayload, fillOverviewLabels, overviewReference, type OverviewKind } from "./overviewUi";
import type { MatchState } from "./types";
import { readMatchState } from "./stateJson";

const json = (state: MatchState) => state as unknown as Prisma.InputJsonValue;
const claimTtl = 5 * 60_000;
export async function publishOverview(client: DreemyClient, kind: OverviewKind, id: string): Promise<boolean> {
    const row =
        kind === "street"
            ? await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: id } })
            : await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
    const original = readMatchState(row?.state);
    if (!row || !original?.overview?.ready || original.phase !== "ended" || original.overview.publication === "sent") return false;
    if (original.overview.publicationFailed || (original.overview.publicationNextAt ?? 0) > Date.now()) return false;
    if (original.overview.publicationClaim && Date.now() - original.overview.publicationClaim.at < claimTtl) return false;
    const channelId = "channelId" in row ? row.channelId : original.overviewContext?.channelId;
    const token = randomUUID();
    const state = structuredClone(original);
    state.overview!.publicationClaim = { token, at: Date.now() };
    state.overview!.publicationAttempts = (state.overview!.publicationAttempts ?? 0) + 1;
    state.overview!.publicationStartedAt ??= Date.now();
    const where = { uuid: id, updatedAt: row.updatedAt };
    const data = { state: json(state) };
    const claimed =
        kind === "street"
            ? await client.prisma.dreemyrp_street_matches.updateMany({ where, data })
            : await client.prisma.dreemyrp_lives.updateMany({ where, data });
    if (!claimed.count) return false;
    try {
        if (!channelId) throw new Error("Partida sem canal para publicar o resumo.");
        const channel = await client.channels.fetch(channelId);
        if (!channel?.isSendable()) throw new Error("Canal do overview indisponível.");
        await fillOverviewLabels(client, state);
        const payload = await overviewPayload(state, kind, id);
        const publicationKey = overviewReference(kind, id);
        for (const embed of payload.embeds)
            if (!embed.data.footer?.text?.includes(publicationKey))
                embed.setFooter({ text: `${embed.data.footer?.text ?? "Dreemy Champions"} · ${publicationKey}` });
        const current =
            kind === "street"
                ? await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: id } })
                : await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
        const latest = readMatchState(current?.state);
        if (!current || latest?.phase !== "ended" || latest.overview?.publicationClaim?.token !== token) return false;
        // Reconcile a prior successful send when the process died before saving its ID.
        let previous: { id: string } | undefined;
        if ((state.overview!.publicationAttempts ?? 0) > 1 && "messages" in channel) {
            let before: string | undefined;
            for (let batch = 0; batch < 10; batch++) {
                const recent = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
                previous = recent.find(
                    (message) =>
                        message.author.id === client.user?.id &&
                        message.embeds.some((embed) => embed.footer?.text?.includes(publicationKey)),
                );
                if (previous || recent.size < 100 || recent.last()!.createdTimestamp < state.overview!.publicationStartedAt!) break;
                before = recent.last()!.id;
                if (batch === 9) throw new Error("Histórico extenso: revisão manual necessária antes de repetir a publicação.");
            }
        }
        const message =
            previous ??
            (await channel.send({
                ...payload,
                nonce: createHash("sha256").update(`overview:${kind}:${id}`).digest("hex").slice(0, 24),
                enforceNonce: true,
            }));
        latest.overview.labels = state.overview!.labels;
        latest.overview.publication = "sent";
        delete latest.overview.publicationNextAt;
        delete latest.overview.publicationError;
        latest.overview.messageId = message.id;
        delete latest.overview.publicationClaim;
        const update = { where: { uuid: id, updatedAt: current.updatedAt }, data: { state: json(latest) } };
        if (kind === "street") await client.prisma.dreemyrp_street_matches.updateMany(update);
        else await client.prisma.dreemyrp_lives.updateMany(update);
        return true;
    } catch (error) {
        const current =
            kind === "street"
                ? await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: id } })
                : await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
        const latest = readMatchState(current?.state);
        if (current && latest?.overview?.publicationClaim?.token === token) {
            const attempts = latest.overview.publicationAttempts ?? 1;
            latest.overview.publicationError = (error instanceof Error ? error.message : "Falha na publicação").slice(0, 300);
            latest.overview.publicationNextAt = Date.now() + Math.min(60 * 60_000, 30_000 * 2 ** Math.min(attempts - 1, 7));
            latest.overview.publicationFailed = attempts >= 8;
            delete latest.overview.publicationClaim;
            const update = { where: { uuid: id, updatedAt: current.updatedAt }, data: { state: json(latest) } };
            if (kind === "street") await client.prisma.dreemyrp_street_matches.updateMany(update);
            else await client.prisma.dreemyrp_lives.updateMany(update);
        }
        console.error("[overview] Não foi possível publicar:", error instanceof Error ? error.message : error);
        return false;
    }
}
const availablePublication = () => [
    {
        OR: [
            { state: { path: ["overview", "publicationFailed"], equals: Prisma.AnyNull } },
            { state: { path: ["overview", "publicationFailed"], equals: false } },
        ],
    },
    {
        OR: [
            { state: { path: ["overview", "publicationNextAt"], equals: Prisma.AnyNull } },
            { state: { path: ["overview", "publicationNextAt"], lte: Date.now() } },
        ],
    },
    {
        OR: [
            { state: { path: ["overview", "publicationClaim"], equals: Prisma.AnyNull } },
            { state: { path: ["overview", "publicationClaim", "at"], lte: Date.now() - claimTtl } },
        ],
    },
];
const started = new WeakSet<DreemyClient>();

export function startOverviewPublisher(client: DreemyClient): void {
    if (started.has(client)) return;
    started.add(client);
    let busy = false;
    const tick = async () => {
        if (busy) return;
        busy = true;
        try {
            const filter: Prisma.dreemyrp_street_matchesWhereInput = {
                status: "done",
                AND: [
                    ...availablePublication(),
                    { state: { path: ["overview", "ready"], equals: true } },
                    { state: { path: ["overview", "publication"], equals: "pending" } },
                ],
            };
            const rows = await client.prisma.dreemyrp_street_matches.findMany({ where: filter, orderBy: { updatedAt: "asc" }, take: 10 });
            for (const row of rows) await publishOverview(client, "street", row.uuid);
            const old = await client.prisma.dreemyrp_lives.findMany({
                where: {
                    AND: [
                        ...availablePublication(),
                        { state: { path: ["phase"], equals: "ended" } },
                        { state: { path: ["overview", "ready"], equals: true } },
                        { state: { path: ["overview", "publication"], equals: "pending" } },
                    ],
                },
                orderBy: { updatedAt: "asc" },
                take: 5,
            });
            for (const row of old) await publishOverview(client, "legacy", row.uuid);
        } catch (error) {
            console.error("[overview] Falha no ciclo:", error instanceof Error ? error.message : error);
        } finally {
            busy = false;
        }
    };
    void tick();
    setInterval(() => void tick(), 15_000).unref();
}
