import { randomUUID, createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type DreemyClient from "../client";
import { goalPayload, goalReference, goalAttachmentName } from "./goalUi";
import type { MatchEvent, MatchState } from "./types";
import { readMatchState } from "./stateJson";

type Kind = "street" | "legacy";
const claimMs = 5 * 60_000;
const json = (state: MatchState) => state as unknown as Prisma.InputJsonValue;
const sameGoal = (a: MatchEvent, b: MatchEvent) => a.kind === "goal" && a.seq === b.seq && a.half === b.half && a.side === b.side;
const inFlight = new WeakMap<DreemyClient, Set<string>>();
/** Durable event outbox: only newly recorded, confirmed goals have a notification. */
export async function publishGoal(client: DreemyClient, kind: Kind, id: string): Promise<boolean> {
    let active = inFlight.get(client);
    if (!active) {
        active = new Set();
        inFlight.set(client, active);
    }
    const key = `${kind}:${id}`;
    if (active.has(key)) return false;
    active.add(key);
    const read = () =>
        kind === "street"
            ? client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: id } })
            : client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
    const update = (updatedAt: Date, state: MatchState) => {
        const args = { where: { uuid: id, updatedAt }, data: { state: json(state) } };
        return kind === "street" ? client.prisma.dreemyrp_street_matches.updateMany(args) : client.prisma.dreemyrp_lives.updateMany(args);
    };
    let event: MatchEvent | undefined, token: string | undefined;
    try {
        const row = await read();
        const state = readMatchState(row?.state);
        if (!row || !state?.overview || state.endedReason === "cancelled") return false;
        // Preserve goal order; later goals wait for the earliest pending notification.
        event = state.overview.events.find((e) => e.goalNotification?.status === "pending");
        const note = event?.goalNotification;
        if (!event || !note || !goalPublicationReady(state)) return false;
        token = randomUUID();
        note.claim = { token, at: Date.now() };
        note.attempts++;
        if (!(await update(row.updatedAt, state)).count) return false;
        const channelId = "channelId" in row ? row.channelId : state.overviewContext?.channelId;
        if (!channelId) throw new Error("Partida sem canal de comemoração.");
        const channel = await client.channels.fetch(channelId);
        if (!channel?.isSendable()) throw new Error("Canal de comemoração indisponível.");
        const ref = goalReference(`${kind}:${id}`, event);
        let previous: { id: string } | undefined;
        if (note.attempts > 1 && "messages" in channel) {
            let before: string | undefined;
            for (let batch = 0; batch < 10; batch++) {
                const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
                previous = messages.find(
                    (m) => m.author.id === client.user?.id && m.attachments.some((a) => a.name === goalAttachmentName(ref)),
                );
                if (previous || messages.size < 100 || messages.last()!.createdTimestamp < note.createdAt) break;
                before = messages.last()!.id;
                if (batch === 9) throw new Error("Histórico extenso: revisar antes de repetir a comemoração.");
            }
        }
        const current = await read(),
            latest = readMatchState(current?.state);
        if (
            !current ||
            !latest?.overview?.events.find((e) => sameGoal(e, event!))?.goalNotification?.claim ||
            latest.overview.events.find((e) => sameGoal(e, event!))!.goalNotification!.claim!.token !== token
        )
            return false;
        const message =
            previous ??
            (await channel.send({
                ...(await goalPayload(state, event, ref)),
                nonce: createHash("sha256").update(ref).digest("hex").slice(0, 24),
                enforceNonce: true,
            }));
        // Other actions may have happened while uploading. Merge only publication metadata.
        for (let attempt = 0; attempt < 5; attempt++) {
            const current = await read(),
                latest = readMatchState(current?.state);
            const currentEvent = latest?.overview?.events.find((e) => sameGoal(e, event!));
            if (!current || !latest?.overview || !currentEvent?.goalNotification) return true;
            if (currentEvent.goalNotification.status === "sent") return true;
            if (currentEvent.goalNotification.claim?.token !== token) return false;
            currentEvent.goalNotification.status = "sent";
            currentEvent.goalNotification.messageId = message.id;
            delete currentEvent.goalNotification.claim;
            latest.overview.goalNotificationsPending = latest.overview.events.some((e) => e.goalNotification?.status === "pending");
            if ((await update(current.updatedAt, latest)).count) return true;
        }
        return false;
    } catch (error) {
        if (event && token)
            for (let attempt = 0; attempt < 3; attempt++) {
                const current = await read(),
                    latest = readMatchState(current?.state);
                const note = latest?.overview?.events.find((e) => sameGoal(e, event!))?.goalNotification;
                if (!current || !latest?.overview || note?.claim?.token !== token) break;
                note.error = (error instanceof Error ? error.message : "Falha na comemoração").slice(0, 250);
                note.nextAt = Date.now() + Math.min(300000, 5000 * 2 ** Math.min(note.attempts, 6));
                if (note.attempts >= 6) note.status = "failed";
                delete note.claim;
                latest.overview.goalNotificationsPending = latest.overview.events.some((e) => e.goalNotification?.status === "pending");
                if ((await update(current.updatedAt, latest)).count) break;
            }
        console.error("[gol] Falha ao publicar comemoração:", error instanceof Error ? error.message : error);
        return false;
    } finally {
        active.delete(key);
    }
}
/** The first pending goal controls eligibility and order within a match. */
export function goalPublicationReady(state: MatchState, now = Date.now()): boolean {
    if (state.endedReason === "cancelled") return false;
    const note = state.overview?.events.find((event) => event.goalNotification?.status === "pending")?.goalNotification;
    return Boolean(note && note.nextAt <= now && (!note.claim || now - note.claim.at >= claimMs));
}

/** Keyset scan avoids letting delayed/reserved matches consume the entire delivery budget. */
export async function processGoalQueue(client: DreemyClient, kind: Kind, budget = kind === "street" ? 20 : 10): Promise<void> {
    let after: string | undefined,
        attempted = 0;
    const where = {
        state: { path: ["overview", "goalNotificationsPending"], equals: true },
        NOT: { state: { path: ["endedReason"], equals: "cancelled" } },
    };
    while (attempted < budget) {
        const args = { where: { ...where, ...(after ? { uuid: { gt: after } } : {}) }, orderBy: { uuid: "asc" as const }, take: 50 };
        const rows =
            kind === "street"
                ? await client.prisma.dreemyrp_street_matches.findMany({
                      ...args,
                      where: { ...args.where, status: { in: ["live", "done"] } },
                  })
                : await client.prisma.dreemyrp_lives.findMany(args);
        if (!rows.length) return;
        for (const row of rows) {
            const state = readMatchState(row.state, `${kind}:${row.uuid}`);
            if (!state || !goalPublicationReady(state)) continue;
            await publishGoal(client, kind, row.uuid);
            if (++attempted >= budget) return;
        }
        after = rows[rows.length - 1].uuid;
        if (rows.length < 50) return;
    }
}
const started = new WeakSet<DreemyClient>();
export function startGoalPublisher(client: DreemyClient): void {
    if (started.has(client)) return;
    started.add(client);
    let busy = false;
    const tick = async () => {
        if (busy) return;
        busy = true;
        try {
            await processGoalQueue(client, "street");
            await processGoalQueue(client, "legacy");
        } catch (error) {
            console.error("[gol] Falha no ciclo:", error instanceof Error ? error.message : error);
        } finally {
            busy = false;
        }
    };
    void tick();
    setInterval(() => void tick(), 3000).unref();
}
