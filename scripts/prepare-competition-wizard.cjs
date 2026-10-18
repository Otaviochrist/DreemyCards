require("dotenv/config");
const { PrismaClient } = require("@prisma/client");

// Preparação aditiva: não usa db push nem remove/altera tabelas existentes.
async function main() {
    const value = process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL;
    if (!value) throw new Error("Configure DATABASE_URL no .env antes de preparar o gerenciamento.");
    const url = new URL(value);
    if (url.hostname.endsWith(".neon.tech")) url.hostname = url.hostname.replace("-pooler.", ".");
    const schema = url.searchParams.get("schema") || "public";
    const quoted = '"' + schema.replaceAll('"', '""') + '"';
    const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
    try {
        await db.$transaction(async (tx) => {
            await tx.$executeRawUnsafe(`ALTER TABLE ${quoted}."dreemycompetitions_editions" ADD COLUMN IF NOT EXISTS "workflow" JSONB NOT NULL DEFAULT '{}'`);
            await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS ${quoted}."dreemyeconomy_salary_awards" (
                "uuid" TEXT NOT NULL PRIMARY KEY,
                "sourceKey" TEXT NOT NULL UNIQUE,
                "editionId" TEXT NOT NULL,
                "participantId" TEXT NOT NULL,
                "clubName" TEXT NOT NULL,
                "amount" BIGINT NOT NULL,
                "seasonId" TEXT,
                "status" TEXT NOT NULL DEFAULT 'pending',
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
            )`);
            await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "dreemyeconomy_salary_awards_status_seasonId_idx" ON ${quoted}."dreemyeconomy_salary_awards" ("status", "seasonId")`);
            await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "dreemyeconomy_salary_awards_editionId_idx" ON ${quoted}."dreemyeconomy_salary_awards" ("editionId")`);
            await tx.dreemyeconomy_salary_awards.findMany({ take: 1 });
        });
        console.log("Gerenciamento preparado: progresso persistente e bônus salariais. Dados existentes preservados.");
    } finally { await db.$disconnect(); }
}
main().catch((error) => { console.error(error instanceof Error ? error.message : "Falha ao preparar o gerenciamento."); process.exitCode = 1; });
