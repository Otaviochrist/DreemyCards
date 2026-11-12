// Revisor 2 — achado 1: empréstimo inconsistente bloqueia a folha? E algum fluxo normal cria o estado?
import type { PrismaClient } from "@prisma/client";
import { acceptOffer, changeOwner, claimClub, closeSeason, leaveClub, openSeason, processPayroll, proposeContract, setTransferWindow } from "../../../src/economy/clubs";
import { resetCharacter } from "../../../src/rp/sheetService";
import { PLAYER_ROLE_GUILD as G } from "../../../src/config/playerRoles";
import { WEEK_MS } from "../../../src/config/clubEconomy";
import { isolatedSchema } from "../lib";

let n = 0;
const id = () => String(700000000000000000n + BigInt(++n));
async function mkSheet(db: PrismaClient) {
    const discordId = id();
    await db.dreemyrp_sheets.create({ data: { discordId, position: "mc", dice: {}, fintas: 3, trained: [], skillId: "r2" } });
    return discordId;
}
const t = (clubId: string, shirtNumber: number, extra = {}) => ({ shirtNumber, guildId: G, channelId: "777000000000000002", clubId, ...extra }) as never;
const outcome = (p: Promise<unknown>) => p.then((v) => `PERMITIDO (${v === null ? "null" : "ok"})`, (e: Error) => `recusado: ${e.message.split("\n").pop()!.slice(0, 95)}`);

async function main() {
    const env = await isolatedSchema("r2loan", 1);
    const db = env.dbs[0];
    const q = <T>(sql: string) => db.$queryRawUnsafe<T[]>(sql);
    const S = `"${env.schema}"`;
    try {
        const season = await openSeason(db, "staff", "R2");
        await setTransferWindow(db, "staff", true);
        const oOwner = await mkSheet(db), dOwner = await mkSheet(db), xOwner = await mkSheet(db);
        const origin = await claimClub(db, oOwner, "Flamengo", G);
        const dest = await claimClub(db, dOwner, "Palmeiras", G);
        const other = await claimClub(db, xOwner, "Santos", G);
        const p = await mkSheet(db), bystander = await mkSheet(db), oMate = await mkSheet(db), dMate = await mkSheet(db);
        const sign = async (owner: string, clubId: string, player: string, salary: bigint, shirt: number) => {
            const o = await proposeContract(db, owner, player, salary, undefined, t(clubId, shirt));
            await acceptOffer(db, player, o.uuid, G, undefined, o.revision);
        };
        await sign(oOwner, origin.uuid, p, 8_000n, 10);
        await sign(oOwner, origin.uuid, oMate, 1_000n, 11);
        await sign(dOwner, dest.uuid, dMate, 1_000n, 12);
        await sign(xOwner, other.uuid, bystander, 3_000n, 9); // clube sem relação com o empréstimo
        const src = (await q<{ uuid: string }>(`SELECT uuid FROM ${S}.dreemyeconomy_contracts WHERE "discordId"='${p}' AND "endedAt" IS NULL`))[0];
        const lo = await proposeContract(db, dOwner, p, 0n, 0n, t(dest.uuid, 20, { kind: "loan", loanMonths: 1, borrowerShare: 50, sourceContractId: src.uuid }));
        await acceptOffer(db, p, lo.uuid, G, undefined, lo.revision);
        await acceptOffer(db, oOwner, lo.uuid, G, undefined, lo.revision);
        const loan = (await q<{ uuid: string; borrowerMemberId: string; endsAt: Date }>(`SELECT uuid, "borrowerMemberId", "endsAt" FROM ${S}.dreemyeconomy_loans`))[0];
        console.log("empréstimo criado pelo fluxo real:", loan.uuid, "vence", loan.endsAt.toISOString());

        // --- Parte A: fluxos normais que poderiam encerrar o vínculo de destino ou esvaziar o dono da origem
        const sid = async (d: string) => (await db.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: d } })).uuid;
        const reset = async (d: string, mode: "delete" | "archive" = "delete") => resetCharacter(db, { discordId: d, expectedSheetId: await sid(d), actorId: "staff", guildId: G, mode });
        const tries: [string, Promise<unknown>][] = [];
        const run = async (label: string, f: () => Promise<unknown>) => console.log(`A · ${label} → ${await outcome(f())}`);
        await run("reset (apagar) da ficha do emprestado", () => reset(p));
        await run("reset (arquivar) da ficha do emprestado", () => reset(p, "archive"));
        await run("emprestado sai do clube (/clube Sair)", () => leaveClub(db, p));
        await run("dono do destino libera o emprestado", () => leaveClub(db, dOwner, p, G));
        await run("dono da origem libera o emprestado", () => leaveClub(db, oOwner, p, G));
        await run("reset do dono da ORIGEM (com sucessor)", () => reset(oOwner));
        await run("reset do dono do DESTINO (com sucessor)", () => reset(dOwner));
        await run("dono do destino passa gestão ao emprestado", () => changeOwner(db, dOwner, p));
        await run("outro clube propõe contrato ao emprestado", () => proposeContract(db, xOwner, p, 100n, undefined, t(other.uuid, 30)));
        await run("emprestado assume clube vago", () => claimClub(db, p, "Santos FC".slice(0, 6) === "Santos" ? "Grêmio" : "Grêmio", G));
        // troca de dono e depois reset do ex-dono (deve ser permitido e inofensivo)
        await run("origem: troca de dono para colega", () => changeOwner(db, oOwner, oMate));
        await run("reset do EX-dono da origem (agora jogador)", () => reset(oOwner));
        await run("reset do NOVO dono da origem", () => reset(oMate));
        void tries;
        const stateA = await q<{ leftAt: Date | null; ownerId: string; returnedAt: Date | null }>(
            `SELECT m."leftAt", c."ownerId", l."returnedAt" FROM ${S}.dreemyeconomy_loans l JOIN ${S}.dreemyrp_members m ON m.uuid = l."borrowerMemberId" JOIN ${S}.dreemyrp_clubs c ON c.uuid = l."originClubId"`,
        );
        console.log("A · estado após todas as tentativas (SQL):", JSON.stringify(stateA));

        // --- Parte B: controle — folha paga normalmente antes da corrupção
        const salaries = async () => (await q<{ n: bigint; s: bigint | null }>(`SELECT count(*) n, sum(amount) s FROM ${S}.dreemyeconomy_ledger WHERE kind='salary'`))[0];
        const s0 = (await q<{ nextPayrollAt: Date }>(`SELECT "nextPayrollAt" FROM ${S}.dreemyeconomy_seasons WHERE uuid='${season.uuid}'`))[0].nextPayrollAt;
        // torna a 1ª semana vencida "agora": recua cursor, contratos e vínculos
        const back = new Date(Date.now() - 3 * WEEK_MS).toISOString();
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyeconomy_seasons SET "nextPayrollAt"=now() - interval '8 days', "openedAt"='${back}'`);
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyeconomy_contracts SET "startedAt"='${back}'`);
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyrp_members SET "joinedAt"='${back}'`);
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyrp_members SET "leftAt"='${back}' WHERE "leftAt" IS NOT NULL`);
        const before = await salaries();
        // paga só a semana de 8 dias atrás (now = 7,5 dias atrás)
        const ctl = await outcome(processPayroll(db, new Date(Date.now() - 7.5 * 24 * 3600_000)));
        const afterCtl = await salaries();
        console.log(`B · controle sem corrupção: processPayroll → ${ctl}; salários ${before.n} → ${afterCtl.n} (soma ${afterCtl.s}) · cursor original ${s0.toISOString()}`);

        // --- Parte C: corrupção sintética (igual à alegação): vínculo de destino encerrado + empréstimo vencido
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyrp_members SET "leftAt"=now() WHERE uuid='${loan.borrowerMemberId}'`);
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyeconomy_loans SET "endsAt"=now() - interval '1 second' WHERE uuid='${loan.uuid}'`);
        const due = await q<{ nextPayrollAt: Date }>(`SELECT "nextPayrollAt" FROM ${S}.dreemyeconomy_seasons WHERE "activeKey"='active'`);
        console.log(`C · folha vencida desde ${due[0].nextPayrollAt.toISOString()} (agora ${new Date().toISOString()})`);
        for (let i = 1; i <= 3; i++) {
            const r = await outcome(processPayroll(db));
            const s = await salaries();
            console.log(`C · tentativa ${i}: processPayroll → ${r}; salários no ledger=${s.n}`);
        }
        const by = await q<{ n: bigint }>(`SELECT count(*) n FROM ${S}.dreemyeconomy_ledger WHERE kind='salary' AND account='user:${bystander}' AND "createdAt" > now() - interval '30 seconds' AND details->>'week' = '${due[0].nextPayrollAt.toISOString()}'`);
        console.log(`C · jogador de clube sem relação (Santos) recebeu a semana vencida? linhas=${by[0].n}`);
        const close = await outcome(closeSeason(db, "staff", season.uuid));
        const sea = await q<{ activeKey: string | null; closedAt: Date | null }>(`SELECT "activeKey","closedAt" FROM ${S}.dreemyeconomy_seasons WHERE uuid='${season.uuid}'`);
        console.log(`C · closeSeason → ${close}; temporada (SQL)=${JSON.stringify(sea[0])}`);

        // --- Parte C2: variante "clube de origem sem gestão"
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyrp_members SET "leftAt"=NULL WHERE uuid='${loan.borrowerMemberId}'`);
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyrp_clubs SET "ownerId"='' WHERE uuid='${origin.uuid}'`);
        console.log(`C2 · origem sem dono: processPayroll → ${await outcome(processPayroll(db))}; salários=${(await salaries()).n}`);

        // --- Parte D: reparo → folha volta
        await db.$executeRawUnsafe(`UPDATE ${S}.dreemyeconomy_loans SET "returnedAt"=now() WHERE uuid='${loan.uuid}'`);
        const fixed = await processPayroll(db).then((v) => `processou ${v} semana(s)`, (e: Error) => `erro: ${e.message.slice(-90)}`);
        const end = await salaries();
        const by2 = await q<{ n: bigint }>(`SELECT count(*) n FROM ${S}.dreemyeconomy_ledger WHERE kind='salary' AND account='user:${bystander}'`);
        console.log(`D · após marcar o empréstimo como devolvido: ${fixed}; salários=${end.n}; linhas do jogador sem relação=${by2[0].n}`);
    } finally {
        await env.drop();
    }
}
main().catch((e) => { console.error("FALHA", e); process.exitCode = 1; });
