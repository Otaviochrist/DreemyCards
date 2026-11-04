/**
 * Creates (or removes) closed fake editions so a player's /ficha → Carreira can be previewed.
 * Usage: npx tsx scripts/career-preview.ts seed <guildId> <discordId>
 *        npx tsx scripts/career-preview.ts remove <guildId>
 */
import "dotenv/config";
import { PrismaClient, type Prisma } from "@prisma/client";

const MARK = "career-preview";
const db = new PrismaClient();
const json = (value: unknown) => value as Prisma.InputJsonValue;
const line = (v: Partial<Record<string, number>>) => ({
    passes: 0,
    completedPasses: 0,
    shots: 0,
    dribbles: 0,
    wonDribbles: 0,
    tackles: 0,
    wonTackles: 0,
    shotsFaced: 0,
    saves: 0,
    ...v,
});

type Game = { home: number; away: number; assists?: number; actions: ReturnType<typeof line> };
const SEASONS: { season: string; opponents: string[]; games: Game[] }[] = [
    {
        season: "2025",
        opponents: ["Palmeiras", "Corinthians", "Santos", "Grêmio"],
        games: [
            { home: 1, away: 0, actions: line({ passes: 6, completedPasses: 5, shotsFaced: 4, saves: 4 }) },
            { home: 2, away: 2, actions: line({ passes: 4, completedPasses: 3, shotsFaced: 6, saves: 4 }) },
            { home: 0, away: 1, actions: line({ passes: 5, completedPasses: 4, shotsFaced: 5, saves: 4 }) },
            { home: 3, away: 0, assists: 1, actions: line({ passes: 7, completedPasses: 7, shotsFaced: 3, saves: 3 }) },
        ],
    },
    {
        season: "2026",
        opponents: ["Flamengo", "Internacional", "Cruzeiro", "Bahia", "Botafogo", "Vasco"],
        games: [
            { home: 2, away: 1, actions: line({ passes: 8, completedPasses: 6, shotsFaced: 7, saves: 6 }) },
            { home: 0, away: 0, actions: line({ passes: 5, completedPasses: 5, shotsFaced: 5, saves: 5 }) },
            { home: 1, away: 3, actions: line({ passes: 6, completedPasses: 4, shotsFaced: 9, saves: 6 }) },
            { home: 2, away: 0, actions: line({ passes: 9, completedPasses: 8, shotsFaced: 3, saves: 3, tackles: 1, wonTackles: 1 }) },
            { home: 1, away: 1, actions: line({ passes: 4, completedPasses: 3, shotsFaced: 6, saves: 5 }) },
            { home: 4, away: 2, assists: 1, actions: line({ passes: 10, completedPasses: 9, shotsFaced: 6, saves: 4 }) },
        ],
    },
];

async function remove(guildId: string) {
    const editions = await db.dreemycompetitions_editions.findMany({ where: { guildId, createdBy: MARK }, select: { uuid: true } });
    const ids = editions.map((e) => e.uuid);
    if (!ids.length) return console.log("Nada para remover.");
    const fixtures = await db.dreemycompetitions_fixtures.findMany({ where: { editionId: { in: ids } }, select: { uuid: true } });
    await db.$transaction([
        db.dreemycompetitions_results.deleteMany({ where: { fixtureId: { in: fixtures.map((f) => f.uuid) } } }),
        db.dreemycompetitions_fixtures.deleteMany({ where: { editionId: { in: ids } } }),
        db.dreemycompetitions_participants.deleteMany({ where: { editionId: { in: ids } } }),
        db.dreemycompetitions_editions.deleteMany({ where: { uuid: { in: ids } } }),
    ]);
    console.log(`Removidas ${ids.length} edições de prévia e ${fixtures.length} jogos.`);
}

async function seed(guildId: string, discordId: string) {
    await remove(guildId);
    const sheet = await db.dreemyrp_sheets.findFirst({ where: { discordId } });
    const view = {
        id: sheet?.uuid ?? `preview:${discordId}`,
        discordId,
        position: sheet?.position ?? "gk",
        dice: sheet?.dice ?? {},
        fintas: sheet?.fintas ?? 2,
        skillId: sheet?.skillId ?? null,
        trained: sheet?.trained ?? [],
    };
    const channel = await db.dreemycompetitions_editions.findFirst({ where: { guildId }, select: { channelId: true } });
    for (const { season, opponents, games } of SEASONS) {
        await db.$transaction(async (tx) => {
            const edition = await tx.dreemycompetitions_editions.create({
                data: {
                    guildId,
                    name: "Prévia de carreira (teste)",
                    season,
                    format: "league",
                    status: "closed",
                    channelId: channel?.channelId ?? "0",
                    createdBy: MARK,
                    publishedAt: new Date(),
                    closedAt: new Date(),
                },
            });
            const mine = await tx.dreemycompetitions_participants.create({
                data: { editionId: edition.uuid, teamKey: "preview:me", name: "Seu clube", seed: 0 },
            });
            for (const [index, game] of games.entries()) {
                const rival = await tx.dreemycompetitions_participants.create({
                    data: { editionId: edition.uuid, teamKey: `preview:${index}`, name: opponents[index], seed: index + 1 },
                });
                const lineup = {
                    home: { captain: discordId, players: [discordId], sheets: [view], resting: [], ready: true, clubId: null },
                };
                const fixture = await tx.dreemycompetitions_fixtures.create({
                    data: {
                        editionId: edition.uuid,
                        stage: 0,
                        round: index + 1,
                        tieId: `preview-${index}`,
                        homeId: mine.uuid,
                        awayId: rival.uuid,
                        status: "done",
                        lineup: json(lineup),
                        homeGoals: game.home,
                        awayGoals: game.away,
                        revision: 1,
                        effectsApplied: true,
                        settledAt: new Date(),
                    },
                });
                await tx.dreemycompetitions_results.create({
                    data: {
                        fixtureId: fixture.uuid,
                        revision: 1,
                        actorId: MARK,
                        reason: "Prévia de carreira.",
                        result: json({
                            homeGoals: game.home,
                            awayGoals: game.away,
                            playerStatistics: {
                                version: 1,
                                coverage: "complete",
                                players: game.assists ? [{ discordId, side: "home", goals: 0, assists: game.assists }] : [],
                            },
                            playerActions: { version: 1, players: { [discordId]: game.actions } },
                        }),
                    },
                });
            }
        });
    }
    console.log(`Prévia criada: ${SEASONS.length} edições, ${SEASONS.reduce((n, s) => n + s.games.length, 0)} jogos.`);
}

async function updateClubs() {
    const editions = await db.dreemycompetitions_editions.findMany({ where: { createdBy: MARK, season: "2025" } });
    if (editions.length !== 1) throw new Error(`Esperava uma prévia de 2025, encontrei ${editions.length}. Nenhum dado alterado.`);
    const edition = editions[0];
    const fixtures = await db.dreemycompetitions_fixtures.findMany({ where: { editionId: edition.uuid }, orderBy: { round: "asc" } });
    const ids = new Set(fixtures.flatMap((f) => (f.lineup as { home?: { players?: string[] } })?.home?.players ?? []));
    if (ids.size !== 1 || fixtures.length !== 4) throw new Error("Prévia não corresponde ao cenário esperado. Nenhum dado alterado.");
    await db.$transaction(async (tx) => {
        const inter = await tx.dreemycompetitions_participants.findUniqueOrThrow({ where: { uuid: fixtures[0].homeId } });
        await tx.dreemycompetitions_participants.update({ where: { uuid: inter.uuid }, data: { name: "Internacional" } });
        const flu = await tx.dreemycompetitions_participants.upsert({
            where: { editionId_teamKey: { editionId: edition.uuid, teamKey: "preview:fluminense" } },
            create: { editionId: edition.uuid, teamKey: "preview:fluminense", name: "Fluminense", seed: 10 },
            update: { name: "Fluminense" },
        });
        for (const [index, fixture] of fixtures.entries()) {
            await tx.dreemycompetitions_fixtures.update({
                where: { uuid: fixture.uuid },
                data: { homeId: index < 2 ? inter.uuid : flu.uuid },
            });
        }
    });
    console.log("Prévia 2025 atualizada: 2 jogos pelo Internacional e 2 pelo Fluminense. Estatísticas preservadas.");
}

const [mode, guildId, discordId] = process.argv.slice(2);
(mode === "update-clubs"
    ? updateClubs()
    : mode === "seed" && guildId && discordId
      ? seed(guildId, discordId)
      : mode === "remove" && guildId
        ? remove(guildId)
        : Promise.reject(new Error("Uso: seed <guildId> <discordId> | remove <guildId>"))
)
    .catch((error) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
