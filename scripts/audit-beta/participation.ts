/** Auditoria beta — TEST-008: participação exclusiva sob concorrência real (PostgreSQL, dois clientes). */
import { randomUUID } from "node:crypto";
import type DreemyClient from "../../src/client";
import { createStreetMatch } from "../../src/rp/streetMatch";
import { finish, isolatedSchema, record, settledSummary, sheet } from "./lib";

async function main() {
    const env = await isolatedSchema("part", 2);
    const [a, b] = env.dbs;
    const ca = { prisma: a } as unknown as DreemyClient;
    const cb = { prisma: b } as unknown as DreemyClient;
    const make = (c: DreemyClient, challenger: string, challenged: string | null) =>
        createStreetMatch(c, { uuid: randomUUID(), challengerId: challenger, challengedId: challenged, homeCaptain: challenger, homePlayers: [challenger], npcConst: 2, channelId: "c" } as never);
    try {
        let good = true;
        let sample = "";
        for (let r = 0; r < 10; r++) {
            const [x, y, z] = [await sheet(a), await sheet(a), await sheet(a)];
            // mesmo desafiante abre dois amistosos ao mesmo tempo; e duas pessoas desafiam a mesma terceira
            const same = await Promise.allSettled([make(ca, x, null), make(cb, x, null)]);
            const target = await Promise.allSettled([make(ca, y, z), make(cb, z, y)]);
            const rows = await a.dreemyrp_street_matches.findMany({ where: { OR: [{ challengerId: { in: [x, y, z] } }, { challengedId: { in: [x, y, z] } }] } });
            const count = (id: string) => rows.filter((row) => row.challengerId === id || row.challengedId === id).length;
            if (settledSummary(same).ok !== 1 || settledSummary(target).ok !== 1 || count(x) !== 1 || count(y) !== 1 || count(z) !== 1) good = false;
            sample = `mesmo desafiante ok=${settledSummary(same).ok}/2 · desafio cruzado ok=${settledSummary(target).ok}/2 · partidas por pessoa=${count(x)},${count(y)},${count(z)} · erro="${settledSummary(same).errors[0] ?? ""}"`;
        }
        record("P1.1", "mesma pessoa em dois amistosos simultâneos e desafios cruzados (10 rodadas)", good, sample);
    } finally {
        await env.drop();
    }
    finish("participation");
    process.exit(process.exitCode ?? 0);
}
main().catch((e) => {
    console.error("ERRO FATAL", e);
    process.exit(1);
});
