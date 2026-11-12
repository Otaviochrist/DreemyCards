// Revisor 2 — achado 4: deadlock forçado (ordem de bloqueio invertida) dentro de financialTransaction: que erro sobe? há retry?
import { Prisma } from "@prisma/client";
import { financialTransaction } from "../../../src/economy/wallet";
import { isolatedSchema } from "../lib";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
    const env = await isolatedSchema("r2fd", 2);
    const [a, b] = env.dbs;
    try {
        await a.dreemyeconomy_wallets.createMany({ data: [{ discordId: "1", balance: 0n }, { discordId: "2", balance: 0n }] });
        const attempts = { a: 0, b: 0 };
        const run = (db: typeof a, who: "a" | "b", first: string, second: string) =>
            financialTransaction(db, async (tx) => {
                attempts[who]++;
                await tx.dreemyeconomy_wallets.update({ where: { discordId: first }, data: { balance: { increment: 1n } } });
                await sleep(300);
                await tx.dreemyeconomy_wallets.update({ where: { discordId: second }, data: { balance: { increment: 1n } } });
            });
        const res = await Promise.allSettled([run(a, "a", "1", "2"), run(b, "b", "2", "1")]);
        res.forEach((r, i) => {
            if (r.status === "fulfilled") return console.log(`tx ${i}: ok`);
            const e = r.reason as Error & { code?: string; meta?: unknown };
            console.log(`tx ${i}: classe=${e.constructor.name} known=${e instanceof Prisma.PrismaClientKnownRequestError} code=${e.code ?? "—"} meta=${JSON.stringify(e.meta ?? null)} msg=${e.message.replace(/\s+/g, " ").slice(-170)}`);
        });
        console.log("execuções do corpo da transação:", JSON.stringify(attempts), "· saldos:", JSON.stringify((await a.dreemyeconomy_wallets.findMany()).map((w) => `${w.discordId}=${w.balance}`)));
    } finally { await env.drop(); }
}
main().catch((e) => { console.error("FALHA", e); process.exitCode = 1; });
