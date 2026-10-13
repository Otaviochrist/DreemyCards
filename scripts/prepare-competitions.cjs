require("dotenv/config");
const { PrismaClient } = require("@prisma/client");
const databaseUrl = new URL(process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL);
if (databaseUrl.hostname.endsWith(".neon.tech")) databaseUrl.hostname = databaseUrl.hostname.replace("-pooler.", ".");
const schema = databaseUrl.searchParams.get("schema") || "public";
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) throw new Error("Nome de schema inválido para preparação.");
const db = new PrismaClient({ datasources: { db: { url: databaseUrl.toString() } } });
(async () => {
    const exists =
        await db.$queryRaw`SELECT table_name FROM information_schema.tables WHERE table_schema=${schema} AND table_name='dreemyrp_street_matches'`;
    if (!exists.length) {
        console.log("Tabela legada ausente; prisma:push poderá criá-la normalmente.");
        return;
    }
    await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
            `ALTER TABLE "${schema}"."dreemyrp_street_matches" ADD COLUMN IF NOT EXISTS "competitionFixtureId" TEXT`,
        );
        const duplicates = await tx.$queryRawUnsafe(
            `SELECT "competitionFixtureId" FROM "${schema}"."dreemyrp_street_matches" WHERE "competitionFixtureId" IS NOT NULL GROUP BY "competitionFixtureId" HAVING COUNT(*) > 1 LIMIT 1`,
        );
        if (duplicates.length) throw new Error("Vínculos duplicados: preparação abortada sem remover dados.");
        await tx.$executeRawUnsafe(
            `CREATE UNIQUE INDEX IF NOT EXISTS "dreemyrp_street_matches_competitionFixtureId_key" ON "${schema}"."dreemyrp_street_matches"("competitionFixtureId")`,
        );
    });
    console.log("Vínculo nullable de competições preparado; nenhum registro removido ou saldo alterado.");
})()
    .catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
