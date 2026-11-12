// Revisor 2 — achado 2: 12 avisos mortos travam a fila? Cliente Discord totalmente falso.
import type DreemyClient from "../../../src/client";
import { startCompetitions } from "../../../src/competitions/runtime";
import { isolatedSchema } from "../lib";

const DEAD = "111000000000000001", LIVE = "222000000000000002";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function scenario(label: string, dead: number, good: number, cycles: number, deadMode: "throw" | "null") {
    const env = await isolatedSchema("r2out", 1);
    const db = env.dbs[0];
    const S = `"${env.schema}"`;
    const errors: string[] = [];
    const origErr = console.error;
    console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
    try {
        const base = Date.now() - 3_600_000;
        for (let i = 0; i < dead; i++)
            await db.$executeRawUnsafe(`INSERT INTO ${S}.dreemycompetitions_outbox (uuid,"sourceKey","channelId",payload,"createdAt") VALUES ('d${i}','dead:${i}','${DEAD}','{"content":"morto ${i}"}', to_timestamp(${(base + i * 1000) / 1000}))`);
        for (let i = 0; i < good; i++)
            await db.$executeRawUnsafe(`INSERT INTO ${S}.dreemycompetitions_outbox (uuid,"sourceKey","channelId",payload,"createdAt") VALUES ('g${i}','good:${i}','${LIVE}','{"content":"resultado ${i}"}', to_timestamp(${(base + 600_000 + i * 1000) / 1000}))`);
        let fetches = 0, sent = 0;
        const perCycle: string[] = [];
        for (let c = 1; c <= cycles; c++) {
            const client = {
                prisma: db,
                channels: {
                    fetch: async (id: string) => {
                        fetches++;
                        if (id === DEAD) {
                            if (deadMode === "null") return null;
                            throw Object.assign(new Error("Unknown Channel"), { code: 10003 });
                        }
                        return { isSendable: () => true, send: async () => ({ id: `msg${++sent}` }) };
                    },
                },
            } as unknown as DreemyClient;
            startCompetitions(client); // objeto novo ⇒ um ciclo imediato
            for (let w = 0; w < 100; w++) {
                await sleep(100);
                const busy = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) n FROM ${S}.dreemycompetitions_outbox WHERE status='processing'`);
                if (w >= 3 && busy[0].n === 0n) break;
            }
            await sleep(300);
            const rows = await db.$queryRawUnsafe<{ kind: string; status: string; n: bigint }[]>(
                `SELECT split_part("sourceKey",':',1) kind, status, count(*) n FROM ${S}.dreemycompetitions_outbox GROUP BY 1,2 ORDER BY 1,2`,
            );
            perCycle.push(`ciclo ${c}: ` + rows.map((r) => `${r.kind}/${r.status}=${r.n}`).join(" "));
        }
        console.log(`\n[${label}] mortos=${dead} (${deadMode}) bons=${good}`);
        for (const l of perCycle) console.log("  " + l);
        const cols = await db.$queryRawUnsafe<{ column_name: string }[]>(`SELECT column_name FROM information_schema.columns WHERE table_schema='${env.schema}' AND table_name='dreemycompetitions_outbox'`);
        console.log(`  fetch chamados=${fetches} · mensagens enviadas=${sent} · erros registrados=${errors.length} (ex.: ${errors[0]?.slice(0, 110)})`);
        console.log(`  colunas da fila: ${cols.map((c) => c.column_name).join(", ")}`);
    } finally {
        console.error = origErr;
        await env.drop();
    }
}
async function main() {
    await scenario("alegação", 12, 3, 6, "throw");
    await scenario("canal não enviável", 12, 3, 3, "null");
    await scenario("controle 11 mortos", 11, 3, 4, "throw");
    await scenario("controle 0 mortos", 0, 3, 1, "throw");
    process.exit(0);
}
main().catch((e) => { console.log("FALHA", e); process.exit(1); });
