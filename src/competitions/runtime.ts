import type DreemyClient from "../client";
import { json } from "./config";
import { advanceCompetition, recoverCompetitionDefense } from "./live";
import { drainOutbox } from "./outbox";
const started = new WeakSet<DreemyClient>();
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : error);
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
                try {
                    const match = await client.prisma.dreemyrp_street_matches.findUnique({ where: { competitionFixtureId: fixture.uuid } });
                    if (match) {
                        await recoverCompetitionDefense(client, match.uuid);
                        await advanceCompetition(client, match.uuid);
                    }
                } catch (error) {
                    console.error(`[competições] Partida ${fixture.uuid} falhou; seguindo para a próxima:`, errorMessage(error));
                }
            }
            const lobbies = await client.prisma.dreemycompetitions_fixtures.findMany({
                where: { status: "lobby", readyDeadline: { lt: new Date() } },
                take: 100,
            });
            for (const fixture of lobbies) {
                try {
                    const deadline = fixture.readyDeadline;
                    if (!deadline) continue;
                    const changed = await client.prisma.dreemycompetitions_fixtures.updateMany({
                        where: { uuid: fixture.uuid, status: "lobby", readyDeadline: deadline },
                        data: { status: "scheduled", readyDeadline: null, lineup: json({}) },
                    });
                    if (!changed.count) continue;
                    const e = await client.prisma.dreemycompetitions_editions.findUniqueOrThrow({ where: { uuid: fixture.editionId } });
                    const sourceKey = `lobby.expired:${fixture.uuid}:${deadline.toISOString()}`;
                    await client.prisma.dreemycompetitions_outbox.upsert({
                        where: { sourceKey },
                        create: {
                            sourceKey,
                            channelId: e.channelId,
                            payload: {
                                content: `Prontidão do jogo \`${fixture.uuid}\` expirou. Capitães podem confirmar novamente; staff decide remarcação/W.O.`,
                            },
                        },
                        update: {},
                    });
                } catch (error) {
                    console.error(`[competições] Lobby ${fixture.uuid} falhou; seguindo para o próximo:`, errorMessage(error));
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
