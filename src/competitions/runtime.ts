import type DreemyClient from "../client";
import { json } from "./config";
import { advanceCompetition, recoverCompetitionDefense } from "./live";
import { drainOutbox } from "./outbox";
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
            await drainOutbox(client);
        } catch (error) {
            console.error("[competições] Ciclo interrompido; tentará novamente:", error instanceof Error ? error.message : error);
        } finally {
            busy = false;
        }
    };
    void tick();
    setInterval(() => void tick(), 15_000).unref();
}
