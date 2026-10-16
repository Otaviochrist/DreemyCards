import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type DreemyClient from "../client";
import { overviewPayload, type OverviewKind } from "./overviewUi";
import type { MatchState } from "./types";

const json = (state: MatchState) => state as unknown as Prisma.InputJsonValue;
const claimTtl = 5 * 60_000;
export async function publishOverview(client: DreemyClient, kind: OverviewKind, id: string): Promise<boolean> {
    const row =
        kind === "street"
            ? await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: id } })
            : await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
    const original = row?.state as MatchState | undefined;
    if (!row || !original?.overview?.ready || original.phase !== "ended" || original.overview.publication === "sent") return false;
    if (original.overview.publicationClaim && Date.now() - original.overview.publicationClaim.at < claimTtl) return false;
    const channelId = "channelId" in row ? row.channelId : original.overviewContext?.channelId;
    if (!channelId) return false;
    const token = randomUUID();
    const state = structuredClone(original);
    state.overview!.publicationClaim = { token, at: Date.now() };
    const where = { uuid: id, updatedAt: row.updatedAt };
    const data = { state: json(state) };
    const claimed =
        kind === "street"
            ? await client.prisma.dreemyrp_street_matches.updateMany({ where, data })
            : await client.prisma.dreemyrp_lives.updateMany({ where, data });
    if (!claimed.count) return false;
    try {
        const channel = await client.channels.fetch(channelId);
        if (!channel?.isSendable()) throw new Error("Canal do overview indisponível.");
        const payload = await overviewPayload(state, kind, id);
        const current =
            kind === "street"
                ? await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: id } })
                : await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
        const latest = current?.state as MatchState | undefined;
        if (!current || latest?.phase !== "ended" || latest.overview?.publicationClaim?.token !== token) return false;
        const message = await channel.send({
            ...payload,
            nonce: createHash("sha256").update(`overview:${kind}:${id}`).digest("hex").slice(0, 24),
            enforceNonce: true,
        });
        latest.overview.publication = "sent";
        latest.overview.messageId = message.id;
        delete latest.overview.publicationClaim;
        const update = { where: { uuid: id, updatedAt: current.updatedAt }, data: { state: json(latest) } };
        if (kind === "street") await client.prisma.dreemyrp_street_matches.updateMany(update);
        else await client.prisma.dreemyrp_lives.updateMany(update);
        return true;
    } catch (error) {
        // Claim expiry allows recovery after Discord/network failures or a process restart.
        console.error("[overview] Não foi possível publicar:", error instanceof Error ? error.message : error);
        return false;
    }
}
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
                    { state: { path: ["overview", "ready"], equals: true } },
                    { state: { path: ["overview", "publication"], equals: "pending" } },
                ],
            };
            const rows = await client.prisma.dreemyrp_street_matches.findMany({ where: filter, orderBy: { updatedAt: "asc" }, take: 10 });
            for (const row of rows) await publishOverview(client, "street", row.uuid);
            const old = await client.prisma.dreemyrp_lives.findMany({
                where: {
                    AND: [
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
