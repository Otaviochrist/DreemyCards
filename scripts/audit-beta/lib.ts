/**
 * Auditoria beta — utilitários de integração. Só roda contra banco descartável local.
 * Recusa qualquer host que não seja loopback para não tocar em produção por engano.
 */
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

export type Check = { id: string; name: string; status: "pass" | "fail" | "info"; detail: string };
export const checks: Check[] = [];

export function record(id: string, name: string, ok: boolean | "info", detail: string) {
    const status = ok === "info" ? "info" : ok ? "pass" : "fail";
    checks.push({ id, name, status, detail });
    console.log(`${status.toUpperCase().padEnd(4)} ${id} · ${name} · ${detail}`);
}

export function baseUrl(): URL {
    const raw = process.env.DATABASE_URL;
    if (!raw) throw new Error("DATABASE_URL ausente.");
    const url = new URL(raw);
    const allowed = process.env.AUDIT_ALLOWED_HOST; // host exato do banco de teste descartável (ex.: Neon do projeto de teste)
    if (!["127.0.0.1", "localhost", "::1"].includes(url.hostname) && url.hostname !== allowed) {
        throw new Error("Auditoria só aceita PostgreSQL em loopback ou no host de teste informado em AUDIT_ALLOWED_HOST.");
    }
    return url;
}

export async function isolatedSchema(prefix: string, clients = 2, poolSize = 10) {
    const schema = `audit_${prefix}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const url = baseUrl();
    url.searchParams.set("schema", schema);
    url.searchParams.set("connection_limit", String(poolSize));
    // SQL cru (UPDATE ... dreemyrp_sheets) precisa cair no schema isolado; em alguns hosts o parâmetro schema não muda o search_path.
    url.searchParams.set("options", `-c search_path=${schema}`);
    const push = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"], {
        env: { ...process.env, DATABASE_URL: url.toString() },
        encoding: "utf8",
    });
    if (push.status !== 0) throw new Error(`db push falhou: ${push.stderr}`);
    const dbs = Array.from({ length: clients }, () => new PrismaClient({ datasources: { db: { url: url.toString() } } }));
    return {
        schema,
        url: url.toString(),
        dbs,
        async truncate() {
            const tables = await dbs[0].$queryRawUnsafe<{ tablename: string }[]>(
                `SELECT tablename FROM pg_tables WHERE schemaname = '${schema}'`,
            );
            await dbs[0].$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${schema}"."${t.tablename}"`).join(", ")} CASCADE`);
        },
        async drop() {
            await dbs[0].$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
            await Promise.all(dbs.map((db) => db.$disconnect()));
        },
    };
}

let seq = 0;
export function uid(): string {
    return String(900000000000000000n + BigInt(++seq));
}

export async function sheet(db: PrismaClient, discordId = uid(), extra: Record<string, unknown> = {}) {
    await db.dreemyrp_sheets.create({
        data: { discordId, position: "mc", dice: {}, fintas: 3, trained: [], skillId: "audit-skill", ...extra },
    });
    return discordId;
}

/** Reconciliação independente: saldo de cada carteira = soma do ledger da conta; nenhum saldo negativo. */
export async function reconcile(db: PrismaClient): Promise<string[]> {
    const problems: string[] = [];
    const wallets = await db.dreemyeconomy_wallets.findMany();
    const sums = await db.dreemyeconomy_ledger.groupBy({ by: ["account"], _sum: { amount: true } });
    const byAccount = new Map(sums.map((s) => [s.account, s._sum.amount ?? 0n]));
    for (const w of wallets) {
        if (w.balance < 0n) problems.push(`carteira ${w.discordId} negativa: ${w.balance}`);
        const sum = byAccount.get(`user:${w.discordId}`) ?? 0n;
        if (sum !== w.balance) problems.push(`carteira ${w.discordId}: saldo ${w.balance} ≠ ledger ${sum}`);
    }
    const clubSums = await db.dreemyeconomy_ledger.groupBy({
        by: ["account"],
        where: { account: { startsWith: "club:" }, NOT: { kind: { startsWith: "salary.award" } } },
        _sum: { amount: true },
    });
    const clubBy = new Map(clubSums.map((s) => [s.account, s._sum.amount ?? 0n]));
    for (const c of await db.dreemyeconomy_clubs.findMany()) {
        if (c.transferBalance < 0n) problems.push(`clube ${c.clubName} com verba negativa`);
        const sum = clubBy.get(`club:${c.clubName}`) ?? 0n;
        if (sum !== c.transferBalance) problems.push(`clube ${c.clubName}: verba ${c.transferBalance} ≠ ledger ${sum}`);
    }
    // Vínculos: no máximo um vínculo ativo por pessoa; contrato ativo exige vínculo no mesmo clube (exceto origem de empréstimo).
    const members = await db.dreemyrp_members.findMany({ where: { leftAt: null } });
    const per = new Map<string, number>();
    for (const m of members) per.set(m.discordId, (per.get(m.discordId) ?? 0) + 1);
    for (const [id, n] of per) if (n > 1) problems.push(`${id} com ${n} vínculos ativos`);
    const sheets = new Set((await db.dreemyrp_sheets.findMany({ select: { uuid: true } })).map((s) => s.uuid));
    for (const m of members) if (!sheets.has(m.sheetId)) problems.push(`vínculo ativo ${m.uuid} aponta para ficha inexistente`);
    const now = new Date();
    const contracts = await db.dreemyeconomy_contracts.findMany({ where: { endedAt: null } });
    const loans = await db.dreemyeconomy_loans.findMany({ where: { returnedAt: null } });
    const live = contracts.filter((c) => !c.validUntil || c.validUntil > now);
    for (const c of live) {
        const linked = members.some((m) => m.discordId === c.discordId && m.clubId === c.clubId);
        const loanOrigin = loans.some((l) => l.discordId === c.discordId && l.originClubId === c.clubId);
        if (!linked && !loanOrigin) problems.push(`contrato ativo ${c.uuid} sem vínculo no clube`);
    }
    const perContract = new Map<string, number>();
    for (const c of live) perContract.set(c.discordId, (perContract.get(c.discordId) ?? 0) + 1);
    for (const [id, n] of perContract) {
        const onLoan = loans.some((l) => l.discordId === id);
        if (n > (onLoan ? 2 : 1)) problems.push(`${id} com ${n} contratos ativos`);
    }
    const shirts = new Map<string, number>();
    for (const c of live) if (c.shirtNumber != null) shirts.set(`${c.clubId}:${c.shirtNumber}`, (shirts.get(`${c.clubId}:${c.shirtNumber}`) ?? 0) + 1);
    for (const [k, n] of shirts) if (n > 1) problems.push(`camisa duplicada ${k}`);
    return problems;
}

export function settledSummary(results: PromiseSettledResult<unknown>[]) {
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const errors = results
        .filter((r): r is PromiseRejectedResult => r.status === "rejected")
        .map((r) => (r.reason instanceof Error ? r.reason.message.split("\n").pop()!.slice(0, 90) : String(r.reason)));
    return { ok, errors };
}

export function finish(name: string) {
    const failed = checks.filter((c) => c.status === "fail");
    console.log(`\n${name}: ${checks.length} verificações, ${failed.length} falha(s).`);
    console.log("JSON " + JSON.stringify(checks));
    if (failed.length) process.exitCode = 2;
}
