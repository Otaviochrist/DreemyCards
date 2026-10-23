require("dotenv/config");
const { PrismaClient } = require("@prisma/client");
async function main() {
    const userId = process.argv[2];
    if (userId && !/^\d{10,}$/.test(userId))
        throw new Error("Informe apenas o ID numérico do usuário, ou nenhum argumento para listar todos.");
    const db = new PrismaClient();
    try {
        const rows = await db.dreemyrp_street_matches.findMany({
            where: { OR: [{ status: "live" }, { status: "lobby", createdAt: { gt: new Date(Date.now() - 10 * 60000) } }] },
            orderBy: { createdAt: "desc" },
        });
        const visible = rows.filter(
            (row) =>
                !userId ||
                row.homePlayers.includes(userId) ||
                row.awayPlayers.includes(userId) ||
                row.challengedId === userId ||
                Object.values(row.state?.narration?.assignments ?? {}).includes(userId),
        );
        if (!visible.length) {
            console.log("Nenhuma partida ativa encontrada.");
            return;
        }
        for (const row of visible) {
            const s = row.state ?? {};
            console.log(
                JSON.stringify({
                    id: row.uuid,
                    tipo: row.competitionFixtureId ? "competicao" : s.clubFixture ? "agendada" : "amistoso",
                    status: row.status,
                    fase: s.phase ?? "lobby",
                    criada: row.createdAt.toISOString(),
                    canal: row.channelId,
                    casa: row.homePlayers,
                    fora: row.awayPlayers,
                    narradores: [...new Set(Object.values(s.narration?.assignments ?? {}))],
                    placar: [s.humanGoals ?? 0, s.npcGoals ?? 0],
                    tempo: s.half ?? null,
                    lances: s.offensiveThisHalf ?? 0,
                }),
            );
        }
        console.log("Consulta concluída. Nenhuma partida foi alterada ou encerrada.");
    } finally {
        await db.$disconnect();
    }
}
main().catch((error) => {
    console.error("Falha na consulta:", error.code ?? "confira a conexão com o banco no .env");
    process.exitCode = 1;
});
