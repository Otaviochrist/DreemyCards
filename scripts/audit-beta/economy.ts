import { processLoans } from "../../src/economy/loans";
/**
 * Auditoria beta — TEST-001 a TEST-006 (parte de banco). PostgreSQL real, dois clientes Prisma
 * independentes (pools separados), corridas repetidas. Nenhuma chamada ao Discord.
 */
import type { PrismaClient } from "@prisma/client";
import type DreemyClient from "../../src/client";
import {
    acceptOffer,
    changeOwner,
    claimClub,
    closeSeason,
    counterOffer,
    leaveClub,
    openSeason,
    processPayroll,
    proposeContract,
    rejectOffer,
    releasePayment,
    setTransferWindow,
} from "../../src/economy/clubs";
import { annualContractEnd, contractEndAfterMonths, loanWages } from "../../src/economy/contractTerms";
import { financialTransaction, initializeWallets, moveWallet, walletBalance } from "../../src/economy/wallet";
import { awardCardsWithStatus, buyPlayer, sellPlayer } from "../../src/controllers/economyManager";
import { nextPayrollDate, WEEK_MS } from "../../src/config/clubEconomy";
import { resetCharacter, respecSheet } from "../../src/rp/sheetService";
import { applyTrainPoint, resolveTraining } from "../../src/rp/store";
import { PLAYER_ROLE_GUILD } from "../../src/config/playerRoles";
import { checks, finish, isolatedSchema, reconcile, record, settledSummary, sheet, uid } from "./lib";

const G = PLAYER_ROLE_GUILD;
const CH = "777000000000000001";
const ROUNDS = Number(process.env.AUDIT_ROUNDS ?? 8);
// AUDIT_BLOCKS="14" roda só o bloco numerado (ordem do arquivo); vazio roda todos. Útil para o T6.1 caber no limite de tempo.
const BLOCKS = (process.env.AUDIT_BLOCKS ?? "").split(",").filter(Boolean).map(Number);
const want = (n: number) => BLOCKS.length === 0 || BLOCKS.includes(n);
const asClient = (db: PrismaClient) => ({ prisma: db }) as unknown as DreemyClient;

async function cardUser(db: PrismaClient, elenco: string[] = []) {
    const id = uid();
    await db.dreemycards_users.create({
        data: { id, timeName: "T", timeSigla: "TTT", money: 0n, elenco, vantages: {}, functionalities: {} },
    });
    return id;
}

function terms(clubId: string, shirtNumber: number, extra: Record<string, unknown> = {}) {
    return { shirtNumber, guildId: G, channelId: CH, clubId, ...extra } as NonNullable<Parameters<typeof proposeContract>[5]>;
}

async function clubWithOwner(db: PrismaClient, name: string) {
    const owner = await sheet(db);
    const club = await claimClub(db, owner, name, G);
    return { owner, club };
}

async function sign(db: PrismaClient, owner: string, clubId: string, player: string, salary: bigint, shirt: number, extra = {}) {
    const offer = await proposeContract(db, owner, player, salary, undefined, terms(clubId, shirt, extra));
    await acceptOffer(db, player, offer.uuid, G, undefined, offer.revision);
    return offer;
}

async function rec(db: PrismaClient, id: string, name: string, extraOk = true, extraDetail = "") {
    const problems = await reconcile(db);
    record(id, name, problems.length === 0 && extraOk, [extraDetail, problems.join("; ") || "reconciliação limpa"].filter(Boolean).join(" · "));
}

async function main() {
    const env = await isolatedSchema("eco");
    const [a, b] = env.dbs;
    try {
        // ---------- TEST-001 carteira e cartas ----------
        if (want(1)) {
            const user = await cardUser(a);
            await Promise.all([initializeWallets(a), initializeWallets(b)]);
            const starters = await a.dreemyeconomy_ledger.count({ where: { sourceKey: `starter:${user}` } });
            const bal = await walletBalance(a, user);
            await rec(a, "T1.1", "inicialização repetida/concorrente", starters === 1 && bal === 10_000n, `starter=${starters} saldo=${bal}`);

            const debits = await Promise.allSettled(
                Array.from({ length: 30 }, (_, i) => financialTransaction(i % 2 ? a : b, (tx) => moveWallet(tx, user, -1_000n, "audit.debit"))),
            );
            const s = settledSummary(debits);
            const after = await walletBalance(a, user);
            const kinds = [...new Set(s.errors)].join(" | ");
            await rec(a, "T1.2", "30 débitos simultâneos de R$1.000 sobre R$10.000", after === 10_000n - BigInt(s.ok) * 1_000n && after >= 0n, `ok=${s.ok} saldo=${after} erros=[${kinds}]`);
        }
        if (want(2)) {
            let good = true;
            const details: string[] = [];
            for (let r = 0; r < ROUNDS; r++) {
                const user = await cardUser(a);
                await walletBalance(a, user);
                const buys = await Promise.all([buyPlayer(asClient(a), user, "card_x", 400), buyPlayer(asClient(b), user, "card_x", 400)]);
                const row = await a.dreemycards_users.findUniqueOrThrow({ where: { id: user } });
                const bal1 = await walletBalance(a, user);
                const owned = row.elenco.filter((c) => c === "card_x").length;
                if (owned !== 1 || bal1 !== 9_600n) good = false;
                const sells = await Promise.all([sellPlayer(asClient(a), user, "card_x", 4), sellPlayer(asClient(b), user, "card_x", 4)]);
                const row2 = await a.dreemycards_users.findUniqueOrThrow({ where: { id: user } });
                const bal2 = await walletBalance(a, user);
                if (row2.elenco.includes("card_x") || bal2 !== 9_604n) good = false;
                if (r === 0) details.push(`compra=${JSON.stringify(buys)} venda=${JSON.stringify(sells)} saldo=${bal2}`);
            }
            await rec(a, "T1.3", `clique duplo em compra e venda da mesma carta (${ROUNDS} rodadas)`, good, details.join(" "));
        }
        if (want(3)) {
            let good = true;
            let sample = "";
            for (let r = 0; r < ROUNDS; r++) {
                const user = await cardUser(a);
                await walletBalance(a, user);
                const cards = [
                    { id: "p1", resaleValue: 5 },
                    { id: "p1", resaleValue: 5 },
                    { id: "p2", resaleValue: 7 },
                ];
                const cd = { field: "dailyCommonCooldown" as const, durationMs: 86_400_000 };
                const res = await Promise.all([
                    awardCardsWithStatus(asClient(a), user, cards, 3_000, cd),
                    awardCardsWithStatus(asClient(b), user, cards, 3_000, cd),
                ]);
                const okCount = res.filter((x) => x.ok).length;
                const bal = await walletBalance(a, user);
                const row = await a.dreemycards_users.findUniqueOrThrow({ where: { id: user } });
                if (okCount !== 1 || bal !== 10_000n - 3_000n + 5n || row.elenco.length !== 2) good = false;
                sample = `ok=${okCount} saldo=${bal} elenco=${row.elenco.length} motivos=${res.map((x) => (x.ok ? "ok" : x.reason)).join(",")}`;
            }
            await rec(a, "T1.4", `pack com cooldown aberto duas vezes ao mesmo tempo (${ROUNDS} rodadas)`, good, sample);
        }
        if (want(4)) {
            const user = await cardUser(a);
            await walletBalance(a, user);
            const res = await buyPlayer(asClient(a), user, "caro", 10_001);
            const neg = await awardCardsWithStatus(asClient(a), user, [{ id: "z", resaleValue: 1 }], 10_001);
            const bal = await walletBalance(a, user);
            await rec(a, "T1.5", "saldo insuficiente não altera nada", !res.ok && !neg.ok && bal === 10_000n, `compra=${JSON.stringify(res)} pack=${neg.ok ? "ok" : neg.reason}`);
        }

        // ---------- TEST-002 contratação ----------
        await env.truncate();
        await openSeason(a, "staff", "Auditoria");
        const fla = await clubWithOwner(a, "Flamengo");
        const pal = await clubWithOwner(a, "Palmeiras");
        if (want(5)) {
            let good = true;
            let sample = "";
            for (let r = 0; r < ROUNDS; r++) {
                const p = await sheet(a);
                const o1 = await proposeContract(a, fla.owner, p, 1_000n, undefined, terms(fla.club.uuid, 30 + r));
                const o2 = await proposeContract(a, pal.owner, p, 1_000n, undefined, terms(pal.club.uuid, 30 + r));
                const res = await Promise.allSettled([acceptOffer(a, p, o1.uuid, G, undefined, 0), acceptOffer(b, p, o2.uuid, G, undefined, 0)]);
                const s = settledSummary(res);
                const links = await a.dreemyrp_members.count({ where: { discordId: p, leftAt: null } });
                const contracts = await a.dreemyeconomy_contracts.count({ where: { discordId: p, endedAt: null } });
                if (s.ok !== 1 || links !== 1 || contracts !== 1) good = false;
                sample = `ok=${s.ok} vínculos=${links} contratos=${contracts} erro=${s.errors[0] ?? "-"}`;
            }
            await rec(a, "T2.1", `dois clubes disputam o mesmo jogador (${ROUNDS} rodadas)`, good, sample);
        }
        if (want(6)) {
            await env.truncate();
            await openSeason(a, "staff", "Auditoria");
            let good = true;
            let sample = "";
            for (let r = 0; r < Math.min(ROUNDS, 4); r++) {
                const name = ["Botafogo", "Corinthians", "Cruzeiro", "Fluminense"][r];
                const c = await clubWithOwner(a, name);
                for (let i = 0; i < 5; i++) await sign(a, c.owner, c.club.uuid, await sheet(a), 100n, 2 + i);
                const [p1, p2] = [await sheet(a), await sheet(a)];
                const o1 = await proposeContract(a, c.owner, p1, 100n, undefined, terms(c.club.uuid, 50));
                const o2 = await proposeContract(a, c.owner, p2, 100n, undefined, terms(c.club.uuid, 51));
                const res = await Promise.allSettled([acceptOffer(a, p1, o1.uuid, G, undefined, 0), acceptOffer(b, p2, o2.uuid, G, undefined, 0)]);
                const s = settledSummary(res);
                const roster = await a.dreemyrp_members.count({ where: { clubId: c.club.uuid, leftAt: null } });
                if (s.ok !== 1 || roster !== 7) good = false;
                sample = `ok=${s.ok} elenco=${roster} erro=${s.errors[0] ?? "-"}`;
            }
            await rec(a, "T2.2", "dois candidatos disputam a 7ª vaga", good, sample);
        }
        if (want(7)) {
            await env.truncate();
            await openSeason(a, "staff", "Auditoria");
            const c = await clubWithOwner(a, "Mirassol"); // teto 20.000
            let good = true;
            let sample = "";
            for (let r = 0; r < Math.min(ROUNDS, 3); r++) {
                const [p1, p2] = [await sheet(a), await sheet(a)];
                const o1 = await proposeContract(a, c.owner, p1, 100n, undefined, terms(c.club.uuid, 10 + r));
                const o2 = await proposeContract(a, c.owner, p2, 100n, undefined, terms(c.club.uuid, 10 + r));
                const res = await Promise.allSettled([acceptOffer(a, p1, o1.uuid, G, undefined, 0), acceptOffer(b, p2, o2.uuid, G, undefined, 0)]);
                const s = settledSummary(res);
                if (s.ok !== 1) good = false;
                sample = `camisa: ok=${s.ok} erro=${s.errors[0] ?? "-"}`;
            }
            const [w1, w2] = [await sheet(a), await sheet(a)];
            const o1 = await proposeContract(a, c.owner, w1, 12_000n, undefined, terms(c.club.uuid, 70));
            const o2 = await proposeContract(a, c.owner, w2, 12_000n, undefined, terms(c.club.uuid, 71));
            const res = await Promise.allSettled([acceptOffer(a, w1, o1.uuid, G, undefined, 0), acceptOffer(b, w2, o2.uuid, G, undefined, 0)]);
            const s = settledSummary(res);
            const sum = await a.dreemyeconomy_contracts.aggregate({ where: { clubId: c.club.uuid, endedAt: null }, _sum: { weeklySalary: true } });
            await rec(a, "T2.3", "mesma camisa e teto salarial disputados", good && s.ok === 1 && (sum._sum.weeklySalary ?? 0n) <= 20_000n, `${sample} · teto: ok=${s.ok} folha=${sum._sum.weeklySalary}`);
        }
        if (want(8)) {
            await env.truncate();
            await openSeason(a, "staff", "Auditoria");
            const c = await clubWithOwner(a, "Flamengo");
            let good = true;
            const outcomes: string[] = [];
            for (let r = 0; r < ROUNDS; r++) {
                const p = await sheet(a);
                const o = await proposeContract(a, c.owner, p, 1_000n, undefined, terms(c.club.uuid, 20 + r));
                const c1 = await counterOffer(a, p, o.uuid, 0, G, 2_000n, 20 + r); // jogador pede 2.000 → rev 1
                const stale = await acceptOffer(a, p, o.uuid, G, undefined, 0).then(
                    () => "aceitou",
                    (e: Error) => e.message,
                );
                if (stale === "aceitou") good = false;
                // dono aceita rev1 enquanto o próprio dono contrapropõe rev1
                const res =
                    r % 2
                        ? await Promise.allSettled([counterOffer(b, c.owner, o.uuid, c1.revision, G, 1_500n, 20 + r), acceptOffer(a, c.owner, o.uuid, G, undefined, c1.revision)])
                        : await Promise.allSettled([acceptOffer(a, c.owner, o.uuid, G, undefined, c1.revision), counterOffer(b, c.owner, o.uuid, c1.revision, G, 1_500n, 20 + r)]);
                const s = settledSummary(res);
                const offer = await a.dreemyeconomy_offers.findUniqueOrThrow({ where: { uuid: o.uuid } });
                const contract = await a.dreemyeconomy_contracts.findFirst({ where: { discordId: p, endedAt: null } });
                const consistent =
                    s.ok === 1 &&
                    ((offer.status === "accepted" && contract?.weeklySalary === 2_000n && offer.revision === 1) ||
                        (offer.status === "pending" && !contract && offer.revision === 2 && offer.weeklySalary === 1_500n));
                if (!consistent) good = false;
                outcomes.push(offer.status === "accepted" ? "A" : "C");
            }
            await rec(a, "T2.4", `contraproposta × aceite na mesma revisão; revisão antiga recusada (${ROUNDS} rodadas)`, good, `desfechos=${outcomes.join("")} (A=aceite venceu, C=contraproposta venceu)`);
        }
        if (want(9)) {
            await env.truncate();
            await openSeason(a, "staff", "Auditoria");
            const c = await clubWithOwner(a, "Flamengo");
            const heir = await sheet(a);
            await sign(a, c.owner, c.club.uuid, heir, 1_000n, 9);
            let good = true;
            const outcomes: string[] = [];
            let owner = c.owner;
            let other = heir;
            for (let r = 0; r < ROUNDS; r++) {
                const p = await sheet(a);
                const o = await proposeContract(a, owner, p, 1_000n, undefined, terms(c.club.uuid, 40 + r));
                const res = r % 2 ? (await Promise.allSettled([changeOwner(b, owner, other), acceptOffer(a, p, o.uuid, G, undefined, 0)])).reverse() : await Promise.allSettled([acceptOffer(a, p, o.uuid, G, undefined, 0), changeOwner(b, owner, other)]);
                const offer = await a.dreemyeconomy_offers.findUniqueOrThrow({ where: { uuid: o.uuid } });
                const contract = await a.dreemyeconomy_contracts.count({ where: { discordId: p, endedAt: null } });
                const link = await a.dreemyrp_members.count({ where: { discordId: p, leftAt: null } });
                if ((offer.status === "accepted") !== (contract === 1) || contract !== link) good = false;
                if (res[1].status === "fulfilled") [owner, other] = [other, owner];
                outcomes.push(`${res[0].status === "fulfilled" ? "A" : "-"}${res[1].status === "fulfilled" ? "G" : "-"}`);
                // expiração e recusa
                if (r === 0) {
                    const q = await sheet(a);
                    const e = await proposeContract(a, owner, q, 1_000n, undefined, terms(c.club.uuid, 90));
                    await a.dreemyeconomy_offers.update({ where: { uuid: e.uuid }, data: { expiresAt: new Date(Date.now() - 1000) } });
                    const expired = await acceptOffer(a, q, e.uuid, G, undefined, 0).then(() => false, () => true);
                    const e2 = await proposeContract(a, owner, q, 1_000n, undefined, terms(c.club.uuid, 91));
                    const rr = await Promise.allSettled([acceptOffer(a, q, e2.uuid, G, undefined, 0), rejectOffer(b, q, e2.uuid, 0, G)]);
                    const st = (await a.dreemyeconomy_offers.findUniqueOrThrow({ where: { uuid: e2.uuid } })).status;
                    const ct = await a.dreemyeconomy_contracts.count({ where: { discordId: q, endedAt: null } });
                    if (!expired || settledSummary(rr).ok !== 1 || (st === "accepted") !== (ct === 1)) good = false;
                    outcomes.push(`[expirada recusada=${expired}; aceite×recusa→${st}]`);
                }
            }
            await rec(a, "T2.5", "aceite × troca de gestão, expiração e aceite × recusa", good, outcomes.join(" "));
        }
        if (want(10)) {
            // transferência com três partes: vendedor e jogador aceitam ao mesmo tempo
            await env.truncate();
            await openSeason(a, "staff", "Auditoria");
            await setTransferWindow(a, "staff", true);
            const seller = await clubWithOwner(a, "Flamengo");
            const buyer = await clubWithOwner(a, "Palmeiras");
            let good = true;
            let sample = "";
            for (let r = 0; r < ROUNDS; r++) {
                const p = await sheet(a);
                await sign(a, seller.owner, seller.club.uuid, p, 1_000n, 10 + r);
                const before = await a.dreemyeconomy_clubs.findMany({ orderBy: { clubName: "asc" } });
                const o = await proposeContract(a, buyer.owner, p, 1_000n, 10_000n, terms(buyer.club.uuid, 10 + r, { kind: "transfer" }));
                const res = await Promise.allSettled([
                    acceptOffer(a, p, o.uuid, G, undefined, 0),
                    acceptOffer(b, seller.owner, o.uuid, G, undefined, 0),
                    acceptOffer(a, p, o.uuid, G, undefined, 0),
                    acceptOffer(b, seller.owner, o.uuid, G, undefined, 0),
                ]);
                const after = await a.dreemyeconomy_clubs.findMany({ orderBy: { clubName: "asc" } });
                const st = (await a.dreemyeconomy_offers.findUniqueOrThrow({ where: { uuid: o.uuid } })).status;
                const dSeller = after[0].transferBalance - before[0].transferBalance;
                const dBuyer = after[1].transferBalance - before[1].transferBalance;
                const dRes = after[0].expenseReserve - before[0].expenseReserve;
                const link = await a.dreemyrp_members.findFirst({ where: { discordId: p, leftAt: null } });
                if (st !== "accepted" || dSeller !== 8_000n || dBuyer !== -10_000n || dRes !== 2_000n || link?.clubId !== buyer.club.uuid) good = false;
                sample = `status=${st} vendedor=+${dSeller} reserva=+${dRes} comprador=${dBuyer} ok=${settledSummary(res).ok}/4`;
                // devolve vaga
                await leaveClub(a, buyer.owner, p, G);
            }
            await rec(a, "T2.6", `transferência: aceites simultâneos e repetidos de jogador e vendedor (${ROUNDS} rodadas)`, good, sample);
        }

        // ---------- TEST-003 contrato e multa ----------
        if (want(11)) {
            const d = (s: string) => new Date(s);
            const cases: [string, string][] = [
                [annualContractEnd(d("2028-02-29T12:00:00Z")).toISOString(), "2029-02-28T12:00:00.000Z"],
                [annualContractEnd(d("2027-02-28T12:00:00Z")).toISOString(), "2028-02-28T12:00:00.000Z"],
                [contractEndAfterMonths(d("2026-01-31T10:00:00Z"), 1).toISOString(), "2026-02-28T10:00:00.000Z"],
                [contractEndAfterMonths(d("2026-08-31T10:00:00Z"), 6).toISOString(), "2027-02-28T10:00:00.000Z"],
                [contractEndAfterMonths(d("2026-12-31T23:30:00Z"), 2).toISOString(), "2027-02-28T23:30:00.000Z"],
            ];
            const bad = cases.filter(([got, want]) => got !== want);
            record("T3.1", "datas: 29/2, fim de mês e virada de ano", bad.length === 0, bad.length ? JSON.stringify(bad) : "5 casos conferem");
            const splits = [0, 1, 33, 50, 99, 100].map((s) => loanWages(12_345n, s));
            const sumOk = splits.every((x) => x.borrower + x.origin === 12_345n && x.borrower >= 0n && x.origin >= 0n);
            record("T4.1", "parcelas de empréstimo somam o salário (ímpar, 0%, 100%)", sumOk, splits.map((x) => `${x.borrower}+${x.origin}`).join(" "));
        }
        if (want(12)) {
            await env.truncate();
            await openSeason(a, "staff", "Auditoria");
            await setTransferWindow(a, "staff", true);
            const origin = await clubWithOwner(a, "Flamengo");
            const buyer = await clubWithOwner(a, "Palmeiras");
            let good = true;
            const outcomes: string[] = [];
            for (let r = 0; r < ROUNDS; r++) {
                const p = await sheet(a);
                await sign(a, origin.owner, origin.club.uuid, p, 1_000n, 10 + r, { releaseClause: 6_000n });
                const pay = await releasePayment(a, p);
                const o = await proposeContract(a, buyer.owner, p, 1_000n, undefined, terms(buyer.club.uuid, 10 + r, { kind: "release", sourceContractId: pay!.contractId }));
                const before = await a.dreemyeconomy_clubs.findMany({ orderBy: { clubName: "asc" } });
                const pair = [() => leaveClub(a, p, undefined, G, pay!), () => acceptOffer(b, p, o.uuid, G, undefined, 0)] as const;
                const res = r % 2 ? (await Promise.allSettled([pair[1](), pair[0]()])).reverse() : await Promise.allSettled([pair[0](), pair[1]()]);
                const s = settledSummary(res);
                const after = await a.dreemyeconomy_clubs.findMany({ orderBy: { clubName: "asc" } });
                const wallet = await walletBalance(a, p);
                const link = await a.dreemyrp_members.findFirst({ where: { discordId: p, leftAt: null } });
                const dOrigin = after[0].transferBalance - before[0].transferBalance;
                const dBuyer = after[1].transferBalance - before[1].transferBalance;
                const self = s.ok === 1 && res[0].status === "fulfilled" && wallet === 4_000n && dOrigin === 6_000n && dBuyer === 0n && !link;
                const bought = s.ok === 1 && res[1].status === "fulfilled" && wallet === 10_000n && dOrigin === 6_000n && dBuyer === -6_000n && link?.clubId === buyer.club.uuid;
                if (!self && !bought) {
                    good = false;
                    outcomes.push(`!ok=${s.ok} carteira=${wallet} origem=${dOrigin} comprador=${dBuyer} erros=${s.errors.join("|")}`);
                } else outcomes.push(self ? "P" : "C");
                if (link) await leaveClub(a, buyer.owner, p, G);
            }
            await rec(a, "T3.2", `multa paga pelo jogador × compra pela multa, simultâneas (${ROUNDS} rodadas)`, good, `desfechos=${outcomes.join("")} (P=jogador pagou, C=clube comprou)`);

            // saldo insuficiente e cláusula alterada após a revisão
            const p = await sheet(a);
            await sign(a, origin.owner, origin.club.uuid, p, 1_000n, 80, { releaseClause: 50_000n });
            const pay = await releasePayment(a, p);
            const poor = await leaveClub(a, p, undefined, G, pay!).then(() => "saiu", (e: Error) => e.message);
            await sign(a, origin.owner, origin.club.uuid, p, 1_000n, 80, { releaseClause: 5_000n }); // renovação muda o contrato
            const stale = await leaveClub(a, p, undefined, G, pay!).then(() => "saiu", (e: Error) => e.message);
            const noPay = await leaveClub(a, p, undefined, G).then(() => "saiu", (e: Error) => e.message);
            const still = await a.dreemyrp_members.count({ where: { discordId: p, leftAt: null } });
            await rec(a, "T3.3", "multa: saldo insuficiente, cláusula alterada e saída sem pagar", poor !== "saiu" && stale !== "saiu" && noPay !== "saiu" && still === 1 && (await walletBalance(a, p)) === 10_000n, `insuficiente="${poor}" · alterada="${stale}" · sem pagar="${noPay}"`);
        }

        // ---------- TEST-004 empréstimo ----------
        if (want(13)) {
            await env.truncate();
            const season = await openSeason(a, "staff", "Auditoria");
            await setTransferWindow(a, "staff", true);
            const origin = await clubWithOwner(a, "Flamengo");
            const dest = await clubWithOwner(a, "Palmeiras");
            const p = await sheet(a);
            await sign(a, origin.owner, origin.club.uuid, p, 10_001n, 10);
            const src = await a.dreemyeconomy_contracts.findFirstOrThrow({ where: { discordId: p, endedAt: null } });
            const tryLoan = (months: number, share: number) =>
                proposeContract(a, dest.owner, p, 0n, 0n, terms(dest.club.uuid, 10, { kind: "loan", loanMonths: months, borrowerShare: share, sourceContractId: src.uuid })).then(
                    (o) => o,
                    (e: Error) => e.message,
                );
            const invalid = [await tryLoan(0, 50), await tryLoan(7, 50), await tryLoan(1.5, 50), await tryLoan(3, -1), await tryLoan(3, 101), await tryLoan(3, 33.3)];
            // prazo além do contrato: encurta o contrato de origem para 2 meses
            await a.dreemyeconomy_contracts.update({ where: { uuid: src.uuid }, data: { validUntil: contractEndAfterMonths(new Date(), 2) } });
            const beyond = await tryLoan(3, 50);
            await a.dreemyeconomy_contracts.update({ where: { uuid: src.uuid }, data: { validUntil: annualContractEnd(new Date()) } });
            record("T4.2", "empréstimo: meses/percentuais inválidos e prazo além do contrato são recusados", invalid.every((x) => typeof x === "string") && typeof beyond === "string", `inválidos=${invalid.filter((x) => typeof x === "string").length}/6 · além="${typeof beyond === "string" ? beyond : "ACEITO"}"`);

            const offer = await tryLoan(1, 33);
            if (typeof offer === "string") throw new Error(`empréstimo válido recusado: ${offer}`);
            // só duas das três partes: não conclui
            await acceptOffer(a, p, offer.uuid, G, undefined, 0);
            const partial = (await a.dreemyeconomy_offers.findUniqueOrThrow({ where: { uuid: offer.uuid } })).status;
            const stranger = await acceptOffer(a, await sheet(a), offer.uuid, G, undefined, 0).then(() => "aceitou", () => "recusado");
            await acceptOffer(a, origin.owner, offer.uuid, G, undefined, 0);
            const loan = await a.dreemyeconomy_loans.findFirstOrThrow({ where: { discordId: p } });
            const bc = await a.dreemyeconomy_contracts.findUniqueOrThrow({ where: { uuid: loan.borrowerContractId } });
            // origem tinha dono + p = 2; preenche até 6 vínculos + 1 reserva: a 7ª contratação deve falhar
            for (let i = 0; i < 5; i++) await sign(a, origin.owner, origin.club.uuid, await sheet(a), 10n, 20 + i);
            const extra = await sheet(a);
            const over = await sign(a, origin.owner, origin.club.uuid, extra, 10n, 40).then(() => "contratou", (e: Error) => e.message);
            await rec(a, "T4.3", "empréstimo exige as três partes; salário dividido; vaga de retorno reservada", partial === "pending" && stranger === "recusado" && bc.weeklySalary + loan.originWage === 10_001n && over !== "contratou", `parcial=${partial} estranho=${stranger} destino=${bc.weeklySalary} origem=${loan.originWage} 7ª vaga="${over}"`);

            // ---------- TEST-005 folha e retorno ----------
            // Recuo no tempo: 3 semanas de folha atrasada com empréstimo ativo, depois retorno coincidindo com um pagamento.
            const monday = nextPayrollDate(new Date());
            const t0 = new Date(monday.getTime() - 6 * WEEK_MS);
            await a.dreemyeconomy_seasons.update({ where: { uuid: season.uuid }, data: { openedAt: new Date(t0.getTime() - WEEK_MS), nextPayrollAt: t0 } });
            await a.dreemyeconomy_contracts.updateMany({ data: { startedAt: new Date(t0.getTime() - WEEK_MS) } });
            await a.dreemyrp_members.updateMany({ data: { joinedAt: new Date(t0.getTime() - WEEK_MS) } });
            await a.dreemyrp_members.updateMany({ where: { discordId: p, leftAt: { not: null } }, data: { leftAt: new Date(t0.getTime() - WEEK_MS + 1000) } });
            // retorno exatamente no 4º vencimento (t0 + 3 semanas)
            const endsAt = new Date(t0.getTime() + 3 * WEEK_MS);
            await a.dreemyeconomy_loans.update({ where: { uuid: loan.uuid }, data: { endsAt } });
            await a.dreemyeconomy_contracts.update({ where: { uuid: bc.uuid }, data: { validUntil: endsAt } });
            const runs = await Promise.allSettled([processPayroll(a), processPayroll(b), processPayroll(a), processPayroll(b)]);
            const again = await processPayroll(a);
            const salaries = await a.dreemyeconomy_ledger.findMany({ where: { kind: "salary", account: `user:${p}` }, orderBy: { createdAt: "asc" } });
            const weeks = new Set(salaries.map((s) => (s.details as { week: string }).week));
            const total = salaries.reduce((x, s) => x + s.amount, 0n);
            const back = await a.dreemyrp_members.findFirst({ where: { discordId: p, leftAt: null } });
            const returns = await a.dreemyeconomy_ledger.count({ where: { kind: "loan.return" } });
            const ownerPaid = await a.dreemyeconomy_ledger.count({ where: { kind: "salary", account: `user:${extra}` } });
            const rs = settledSummary(runs);
            await rec(
                a,
                "T5.1",
                "6 semanas atrasadas, 4 workers simultâneos, retorno de empréstimo coincidindo com pagamento",
                again === 0 && salaries.length === 6 && weeks.size === 6 && total === 6n * 10_001n && back?.clubId === origin.club.uuid && returns === 1 && ownerPaid === 0,
                `workers ok=${rs.ok}/4 erros=[${[...new Set(rs.errors)].join("|")}] · semanas pagas=${salaries.length} total=${total} (esperado ${6n * 10_001n}) · retorno=${returns} · clube atual=${back?.clubId === origin.club.uuid ? "origem" : "outro"}`,
            );

            // empréstimo inconsistente no lote
            const p2 = await sheet(a);
            await leaveClub(a, origin.owner, (await a.dreemyrp_members.findFirstOrThrow({ where: { clubId: origin.club.uuid, leftAt: null, discordId: { notIn: [origin.owner, p] } } })).discordId, G);
            await sign(a, origin.owner, origin.club.uuid, p2, 5_000n, 60);
            const src2 = await a.dreemyeconomy_contracts.findFirstOrThrow({ where: { discordId: p2, endedAt: null } });
            const l2 = await proposeContract(a, dest.owner, p2, 0n, 0n, terms(dest.club.uuid, 61, { kind: "loan", loanMonths: 1, borrowerShare: 50, sourceContractId: src2.uuid }));
            await acceptOffer(a, p2, l2.uuid, G, undefined, 0);
            await acceptOffer(a, origin.owner, l2.uuid, G, undefined, 0);
            const loan2 = await a.dreemyeconomy_loans.findFirstOrThrow({ where: { discordId: p2 } });
            // corrupção sintética: vínculo do destino encerrado por fora + empréstimo vencido
            await a.dreemyrp_members.update({ where: { uuid: loan2.borrowerMemberId }, data: { leftAt: new Date() } });
            await a.dreemyeconomy_loans.update({ where: { uuid: loan2.uuid }, data: { endsAt: new Date(Date.now() - 1000) } });
            // Depois do A-06: em vez de voltar a folha para uma semana já paga, roda a folha da próxima semana devida,
            // para que exista salário novo a contar.
            const s2 = await a.dreemyeconomy_seasons.findUniqueOrThrow({ where: { uuid: season.uuid } });
            const paidBefore = await a.dreemyeconomy_ledger.count({ where: { kind: "salary" } });
            const blocked = await processPayroll(a, s2.nextPayrollAt).then((n) => `processou ${n}`, (e: Error) => e.message);
            const paidAfter = await a.dreemyeconomy_ledger.count({ where: { kind: "salary" } });
            const closing = await closeSeason(a, "staff", season.uuid).then(() => "fechou", (e: Error) => e.message.slice(0, 80));
            record(
                "T5.2",
                "um empréstimo inconsistente não deveria impedir a folha dos demais",
                paidAfter > paidBefore,
                `processPayroll → "${blocked}" · salários pagos na semana devida: ${paidAfter - paidBefore} (os demais contratos ficaram sem receber) · closeSeason → "${closing}"`,
            );
            // repara a corrupção para seguir
            await a.dreemyeconomy_loans.update({ where: { uuid: loan2.uuid }, data: { returnedAt: new Date() } });
            await a.dreemyeconomy_contracts.updateMany({ where: { discordId: p2, endedAt: null }, data: { endedAt: new Date() } });
            const stillBlocked = await processLoans(a);
            record("T5.2b", "após o reparo nenhum empréstimo fica pendente", stillBlocked.length === 0, `pendentes=${stillBlocked.length}`);
            const closes = await Promise.allSettled([closeSeason(a, "staff", season.uuid), closeSeason(b, "staff", season.uuid)]);
            const closedCount = await a.dreemyeconomy_ledger.count({ where: { kind: "season.close" } });
            const openAnnual = await a.dreemyeconomy_contracts.count({ where: { endedAt: null } });
            const future = await processPayroll(a, new Date(Date.now() + 5 * WEEK_MS));
            record("T5.3", "fechamento concorrente fecha uma vez; sem salário entre temporadas", closedCount === 1 && future === 0, `fechamentos ok=${settledSummary(closes).ok}/2 registros=${closedCount} · contratos anuais ainda vigentes=${openAnnual} · folhas sem temporada=${future}`);
        }

        // ---------- TEST-006 ficha ----------
        if (want(14)) {
            await env.truncate();
            await openSeason(a, "staff", "Auditoria");
            const c = await clubWithOwner(a, "Flamengo");
            let good = true;
            const notes: string[] = [];
            for (let r = 0; r < ROUNDS; r++) {
                const p = await sheet(a, undefined, { respecs: 1, xp: 5 });
                const row = await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: p } });
                await walletBalance(a, p);
                const o = await proposeContract(a, c.owner, p, 100n, undefined, terms(c.club.uuid, 10 + r));
                const res = await Promise.allSettled([
                    resetCharacter(a, { discordId: p, expectedSheetId: row.uuid, actorId: p, guildId: G, mode: r % 2 ? "archive" : "delete" }),
                    acceptOffer(b, p, o.uuid, G, undefined, 0),
                    respecSheet(a, p, undefined, row.uuid),
                    applyTrainPoint(asClient(b), row, "passe", true),
                    resolveTraining(asClient(a), row, () => 0.5),
                ]);
                const exists = await a.dreemyrp_sheets.findUnique({ where: { discordId: p } });
                const link = await a.dreemyrp_members.count({ where: { discordId: p, leftAt: null } });
                const contract = await a.dreemyeconomy_contracts.count({ where: { discordId: p, endedAt: null } });
                const pending = await a.dreemyeconomy_offers.count({ where: { discordId: p, status: "pending" } });
                if (!exists && (link || contract || pending)) {
                    good = false;
                    notes.push(`rodada ${r}: ficha apagada com vínculo=${link} contrato=${contract} proposta=${pending}`);
                }
                if (exists) notes.push(`rodada ${r}: reset não concluiu (${res[0].status === "rejected" ? (res[0].reason as Error).message.replace(/\s+/g, " ").slice(-200) + " code=" + String((res[0].reason as { code?: string }).code) : "null"})`);
            }
            const archives = await a.dreemyrp_sheet_archive.count();
            await rec(a, "T6.1", `reset × aceite de contrato × respec × treino simultâneos (${ROUNDS} rodadas)`, good, `${notes.join("; ") || "sem resíduo"} · arquivos=${archives}`);
        }
        if (want(15)) {
            // dono reseta: sucessão; contrato acima de 40% do sucessor encerra; clube sem sucessor fica vago sem perder verba
            await env.truncate();
            await openSeason(a, "staff", "Auditoria");
            const c = await clubWithOwner(a, "Mirassol");
            const heir = await sheet(a);
            await sign(a, c.owner, c.club.uuid, heir, 9_000n, 9); // 45% do teto de 20.000
            const row = await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: c.owner } });
            const out = await resetCharacter(a, { discordId: c.owner, expectedSheetId: row.uuid, actorId: c.owner, guildId: G, mode: "archive" });
            const club = await a.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: c.club.uuid } });
            const heirContract = await a.dreemyeconomy_contracts.count({ where: { discordId: heir, endedAt: null } });
            const heirRow = await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: heir } });
            const out2 = await resetCharacter(a, { discordId: heir, expectedSheetId: heirRow.uuid, actorId: heir, guildId: G, mode: "delete" });
            const vacant = await a.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: c.club.uuid } });
            const budget = await a.dreemyeconomy_clubs.findUniqueOrThrow({ where: { clubName: "Mirassol" } });
            const stale = await resetCharacter(a, { discordId: heir, expectedSheetId: heirRow.uuid, actorId: heir, guildId: G, mode: "delete" });
            await rec(a, "T6.2", "reset do dono: sucessão, contrato >40% encerrado, clube vago preserva verba, repetição é nula", out?.clubEffect === "transferred" && club.ownerId === heir && heirContract === 0 && out2?.clubEffect === "closed" && vacant.ownerId === "" && budget.transferBalance === 300_000n && stale === null, `efeitos=${out?.clubEffect},${out2?.clubEffect} sucessorContrato=${heirContract} verba=${budget.transferBalance} repetição=${stale}`);
        }
        if (want(16)) {
            // treino diário e ponto de treino em clique duplo
            await env.truncate();
            const p = await sheet(a, undefined, { xp: 5, dice: {} });
            const row = await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: p } });
            const daily = await Promise.all([resolveTraining(asClient(a), row, () => 0.5), resolveTraining(asClient(b), row, () => 0.5), resolveTraining(asClient(a), row, () => 0.5)]);
            const mid = await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: p } });
            const pts = await Promise.allSettled([applyTrainPoint(asClient(a), mid, "passe", true), applyTrainPoint(asClient(b), mid, "passe", true), applyTrainPoint(asClient(a), mid, "chute", true)]);
            const end = await a.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: p } });
            const okPts = pts.filter((x) => x.status === "fulfilled" && (x.value as { ok: boolean }).ok).length;
            record("T6.3", "treino diário e gasto de XP em clique duplo", daily.filter((d) => d.ok).length === 1 && mid.xp === 6 && okPts === 1 && end.xp === 1, `treinos ok=${daily.filter((d) => d.ok).length}/3 xp após treino=${mid.xp} · pontos aplicados=${okPts}/3 xp final=${end.xp} dados=${JSON.stringify(end.dice)}`);
        }
    } finally {
        await env.drop();
    }
    finish("economy");
    void checks;
}

main().catch((error) => {
    console.error("ERRO FATAL", error);
    process.exitCode = 1;
});
