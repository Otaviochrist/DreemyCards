"use strict";
require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const args = process.argv.slice(2),
    id = args[0],
    kind = args.includes("--legacy") ? "legacy" : "street";
if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id ?? "") || args.slice(1).some((arg) => !["--check", "--legacy"].includes(arg))) {
    console.error("Uso: node scripts/retry-overview.cjs UUID [--check] [--legacy]");
    process.exitCode = 1;
} else {
    const prisma = new PrismaClient();
    (async () => {
        const model = kind === "street" ? prisma.dreemyrp_street_matches : prisma.dreemyrp_lives;
        const row = await model.findUnique({ where: { uuid: id } }),
            state = row?.state;
        if (!row || state?.phase !== "ended" || !state.overview?.ready) throw new Error("Não há resumo final pronto para essa partida.");
        if (state.overview.publication === "sent") throw new Error("O resumo já foi publicado; nenhuma tarefa foi criada.");
        if (state.overview.publicationClaim && Date.now() - state.overview.publicationClaim.at < 300000)
            throw new Error("Publicação em andamento. Aguarde a reserva expirar.");
        console.log(
            JSON.stringify({
                id,
                kind,
                attempts: state.overview.publicationAttempts ?? 0,
                failed: state.overview.publicationFailed ?? false,
                error: state.overview.publicationError ?? null,
            }),
        );
        if (args.includes("--check")) return console.log("Consulta concluída. Nenhum dado foi alterado.");
        const updated = structuredClone(state);
        updated.overview.publicationFailed = false;
        updated.overview.publicationNextAt = 0;
        // Preserve nonzero attempts and first-attempt timestamp so Discord reconciliation still runs.
        updated.overview.publicationAttempts = 1;
        delete updated.overview.publicationClaim;
        const result = await model.updateMany({ where: { uuid: id, updatedAt: row.updatedAt }, data: { state: updated } });
        if (!result.count) throw new Error("A partida mudou. Confira novamente.");
        console.log("Tarefa liberada. O worker do bot tentará publicar novamente.");
    })()
        .catch((error) => {
            console.error(error.message);
            process.exitCode = 1;
        })
        .finally(() => prisma.$disconnect());
}
