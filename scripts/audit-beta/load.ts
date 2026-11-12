/**
 * Auditoria beta — TASK-017 a TASK-021. Harness de carga em laço aberto.
 * Importa serviços reais sem login do bot; PostgreSQL descartável; Discord simulado.
 * Não é promessa de capacidade em produção: mede este host, este banco e este perfil.
 */
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import type { Prisma, PrismaClient } from "@prisma/client";
import type DreemyClient from "../../src/client";
import { acceptOffer, claimClub, openSeason, proposeContract, rejectOffer } from "../../src/economy/clubs";
import { walletBalance } from "../../src/economy/wallet";
import { buyPlayer, sellPlayer } from "../../src/controllers/economyManager";
import { clubFinance, pendingOffersFor } from "../../src/rp/clubService";
import { applyTrainPoint, getSheet, resolveTraining } from "../../src/rp/store";
import { isUserBlacklisted } from "../../src/security/authorization";
import { SERIE_A_CLUBS } from "../../src/config/serieA";
import { PLAYER_ROLE_GUILD } from "../../src/config/playerRoles";
import { streetKickoffState, type MatchState, type StreetMatchState } from "../../src/rp/types";
import { advanceBotAction } from "../../src/rp/streetBots";
import { newOverview } from "../../src/rp/matchOverview";
import { mutateStreetMatch, streetStateOf } from "../../src/rp/streetMatch";
import { matchDetailPage, matchSummaryPage } from "../../src/ui/matchMomentum";
import { roundPoster } from "../../src/ui/roundPoster";
import { startCompetitions } from "../../src/competitions/runtime";
import { startPayroll } from "../../src/economy/payroll";
import { startPlayerRoleSync } from "../../src/rp/playerRoles";
import { isolatedSchema, reconcile } from "./lib";

const G = PLAYER_ROLE_GUILD;
const env = (k: string, d: string) => process.env[k] ?? d;
const WARM = Number(env("LOAD_WARM_S", "30"));
const MEASURE = Number(env("LOAD_MEASURE_S", "120"));
const SEED = Number(env("LOAD_SEED", "20261112"));
const MEM_MB = Number(env("LOAD_MEM_MB", "1024"));
const CPU_QUOTA = Number(env("LOAD_CPU_QUOTA", "1"));
const POOL = Number(env("LOAD_POOL", "5"));
const PROFILE = env("LOAD_PROFILE", "mixed"); // mixed | db | canvas
const CACHE = env("LOAD_CACHE", "mixed"); // cold | warm | mixed
const DISCORD = env("LOAD_DISCORD", "ok"); // ok | slow | 429
const LABEL = env("LOAD_LABEL", "curva");
const WINDOW = 30;

function mulberry32(a: number) {
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const pct = (xs: number[], p: number) => {
    if (!xs.length) return 0;
    const s = [...xs].sort((a, b) => a - b);
    return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type OpKind = "query" | "image" | "match" | "sheet" | "market";
type User = { id: string; club?: { uuid: string; name: string; ownerId: string }; owner: boolean; match: string; n: number; day: number };
type Sample = { kind: OpKind; sched: number; ack: number; done: number; outcome: "ok" | "refused" | "error"; note?: string };

class Refusal extends Error {}

async function seed(db: PrismaClient, count: number) {
    const client = { prisma: db } as unknown as DreemyClient;
    await openSeason(db, "staff", "Carga");
    const users: User[] = [];
    for (let n = 0; n < count; n++) {
        const id = String(800000000000000000n + BigInt(n + 1));
        await db.dreemycards_users.create({ data: { id, timeName: `T${n}`, timeSigla: "TST", money: 0n, elenco: [], vantages: {}, functionalities: {} } });
        await db.dreemyrp_sheets.create({ data: { discordId: id, position: "mc", dice: {}, fintas: 3, trained: [], skillId: "audit", xp: 3 } });
        await walletBalance(db, id);
        users.push({ id, owner: false, match: "", n, day: 0 });
    }
    // clubes: até 20 donos; os demais assinam contrato (máx. 7 por clube)
    const clubs: User["club"][] = [];
    for (let n = 0; n < Math.min(count, 20); n++) {
        const c = await claimClub(db, users[n].id, SERIE_A_CLUBS[n], G);
        users[n].club = { uuid: c.uuid, name: c.name, ownerId: users[n].id };
        users[n].owner = true;
        clubs.push(users[n].club);
    }
    for (let n = 20; n < count; n++) {
        const club = clubs[n % clubs.length]!;
        const offer = await proposeContract(db, club.ownerId, users[n].id, 500n, undefined, { shirtNumber: 2 + Math.floor(n / 20), guildId: G, channelId: "100", clubId: club.uuid });
        await acceptOffer(db, users[n].id, offer.uuid, G, undefined, 0);
        users[n].club = club;
    }
    // partidas: grupos de até 7 usuários por partida (limite de humanos por lado)
    const matches: string[] = [];
    for (let n = 0; n < count; n += 7) {
        const row = await db.dreemyrp_street_matches.create({
            data: { challengerId: "npc:home", homeCaptain: "npc:home", awayCaptain: "npc:away", homePlayers: [], awayPlayers: [], npcConst: 2, status: "live", state: freshState(`m${n}`) as unknown as Prisma.InputJsonValue },
        });
        matches.push(row.uuid);
        for (let k = n; k < Math.min(count, n + 7); k++) users[k].match = row.uuid;
    }
    void client;
    return { users, matches };
}

function freshState(id: string): StreetMatchState {
    const st = streetKickoffState(id, "npc:home", "npc:away", [], [], 2);
    st.overview = newOverview();
    return st;
}

/** Estado encerrado com eventos, para renderização realista do overview. */
function endedState(random: () => number, id: string): MatchState {
    let st = freshState(id);
    for (let i = 0; i < 400 && st.phase !== "ended"; i++) {
        const r = advanceBotAction(st, [], random, Date.now() + 1e9);
        if (!r) break;
        st = { ...r.state, lastBotActionAt: 0 };
    }
    st.overviewContext = { guildId: "g", channelId: "c", homeName: "Palmeiras", awayName: "Flamengo" };
    return st;
}

async function runLevel(usersCount: number, rep: number, soakSeconds?: number) {
    const rng = mulberry32(SEED + usersCount * 1000 + rep);
    const schema = await isolatedSchema("load", 1, POOL);
    const db = schema.dbs[0];
    const client = { prisma: db } as unknown as DreemyClient;
    const { users, matches } = await seed(db, usersCount);
    const warmState = endedState(mulberry32(7), "warm");
    await matchSummaryPage(warmState, 0).catch(() => undefined);

    // Discord simulado para os workers reais (fila de avisos, cargos, folha)
    let discordCalls = 0;
    const discordDelay = async () => {
        discordCalls++;
        if (DISCORD === "slow") await sleep(3_000);
        else if (DISCORD === "429") {
            if (discordCalls % 2) throw Object.assign(new Error("429 rate limited (simulado)"), { status: 429 });
            await sleep(1_000);
        } else await sleep(40);
    };
    const fakeDiscord = {
        prisma: db,
        channels: { fetch: async () => ({ isSendable: () => true, send: async () => (await discordDelay(), { id: String(discordCalls) }) }) },
        rest: { get: async () => (await discordDelay(), { roles: [] }), put: discordDelay, delete: discordDelay },
    } as unknown as DreemyClient;
    startCompetitions(fakeDiscord);
    startPlayerRoleSync(fakeDiscord);
    startPayroll(db);

    const mix: [OpKind, number][] =
        PROFILE === "db"
            ? [["query", 0.5], ["match", 0.25], ["sheet", 0.125], ["market", 0.125]]
            : PROFILE === "canvas"
              ? [["image", 1]]
              : [["query", 0.4], ["image", 0.2], ["match", 0.2], ["sheet", 0.1], ["market", 0.1]];
    const pick = () => {
        let x = rng();
        for (const [k, w] of mix) if ((x -= w) <= 0) return k;
        return mix[mix.length - 1][0];
    };

    const duration = soakSeconds ?? WARM + MEASURE;
    const warm = soakSeconds ? 0 : WARM;
    type Planned = { at: number; user: User; kind: OpKind; r: number };
    const plan: Planned[] = [];
    for (const user of users) {
        let t = rng() * 10;
        while (t < duration) {
            plan.push({ at: t, user, kind: pick(), r: rng() });
            t += 5 + rng() * 10;
        }
    }
    plan.sort((x, y) => x.at - y.at);

    const samples: Sample[] = [];
    const inflight = new Map<number, number>();
    let stateSeq = 0;

    const ops: Record<OpKind, (u: User, r: number) => Promise<void>> = {
        async query(u, r) {
            if (r < 0.34 || !u.club) {
                await getSheet(client, u.id);
                await walletBalance(db, u.id);
            } else if (r < 0.67) await clubFinance(db, u.club, u.owner);
            else await pendingOffersFor(db, u.id, G);
        },
        async image(u, r) {
            const cold = CACHE === "cold" || (CACHE === "mixed" && r < 0.5);
            if (r < 0.2 && CACHE === "mixed" && env("LOAD_POSTER", "1") === "1") {
                await roundPoster(1 + (u.n % 38), SERIE_A_CLUBS.slice(0, 20).reduce<{ home: string; away: string; score?: { home: number; away: number } }[]>((acc, name, i, all) => (i % 2 ? acc : [...acc, { home: name, away: all[i + 1], score: { home: i % 3, away: (i + u.n) % 3 } }]), []));
                return;
            }
            const st = cold ? endedState(mulberry32(SEED + ++stateSeq), `c${stateSeq}`) : warmState;
            if (r > 0.8) await matchDetailPage(st, "stats", 0);
            else await matchSummaryPage(st, 0);
        },
        async match(u) {
            const res = await mutateStreetMatch(client, u.match, "live", (row) => {
                const st = streetStateOf(row);
                if (!st) return "estado inválido";
                if (st.phase === "ended") return { state: freshState(row.uuid) as unknown as Prisma.InputJsonValue };
                const step = advanceBotAction(st, [], Math.random, Date.now() + 1e9);
                if (!step) return "sem lance";
                const next = step.state.phase === "ended" ? freshState(row.uuid) : { ...step.state, lastBotActionAt: 0 };
                return { state: next as unknown as Prisma.InputJsonValue };
            });
            if (!res.ok) throw new Refusal(res.error);
        },
        async sheet(u, r) {
            const sheet = await getSheet(client, u.id);
            if (!sheet) throw new Error("ficha sumiu");
            if (r < 0.6) {
                const out = await resolveTraining(client, sheet, Math.random, `d${u.n}-${++u.day}`);
                if (!out.ok) throw new Refusal(out.reason);
            } else {
                const out = await applyTrainPoint(client, sheet, "passe", true);
                if (!out.ok) throw new Refusal(out.error);
            }
        },
        async market(u, r) {
            if (u.owner && r < 0.3) {
                const target = users[(u.n + 1 + Math.floor(r * 1000)) % users.length];
                try {
                    const offer = await proposeContract(db, u.id, target.id, 100n, undefined, { shirtNumber: 90 + (u.n % 9), guildId: G, channelId: "100", clubId: u.club!.uuid });
                    await rejectOffer(db, u.id, offer.uuid, 0, G);
                } catch (e) {
                    if (e instanceof Error && !("code" in e) && !/Transaction|deadlock|conflict/i.test(e.message)) throw new Refusal(e.message);
                    throw e;
                }
                return;
            }
            const card = `load_${u.n}`;
            const res = r < 0.65 ? await buyPlayer(client, u.id, card, 100) : await sellPlayer(client, u.id, card, 1);
            if (!res.ok) {
                if (res.reason === "conflict") throw new Error("conflito de serialização exposto ao usuário");
                throw new Refusal(res.reason);
            }
        },
    };

    // amostragem
    const loop = monitorEventLoopDelay({ resolution: 10 });
    loop.enable();
    type Win = { t: number; lagMax: number; lagP99: number; cpu: number; rssMb: number; extMb: number; inflight: number; oldestMs: number; outbox: number; outboxAgeS: number; pg: number; offered: number; done: number; errors: number; ackP99: number };
    const windows: Win[] = [];
    let cpuPrev = process.cpuUsage();
    let tPrev = performance.now();
    let winIdx = 0;
    let peakRss = 0;
    const start = performance.now();
    const windowTimer = setInterval(async () => {
        const now = performance.now();
        const cpu = process.cpuUsage(cpuPrev);
        cpuPrev = process.cpuUsage();
        const wall = now - tPrev;
        tPrev = now;
        const mem = process.memoryUsage();
        peakRss = Math.max(peakRss, mem.rss);
        const from = start + winIdx * WINDOW * 1000;
        const to = from + WINDOW * 1000;
        winIdx++;
        const inWin = samples.filter((s) => s.sched >= from && s.sched < to);
        const offered = plan.filter((p) => start + p.at * 1000 >= from && start + p.at * 1000 < to).length;
        const lagP99 = loop.percentile(99) / 1e6;
        const lagMax = loop.max / 1e6;
        loop.reset();
        let outbox = 0,
            outboxAgeS = 0,
            pg = 0;
        try {
            const [o] = await db.$queryRawUnsafe<{ n: bigint; age: number | null }[]>(`SELECT count(*) AS n, extract(epoch FROM now() - min("createdAt"))::float AS age FROM "${schema.schema}"."dreemycompetitions_outbox" WHERE status <> 'sent'`);
            outbox = Number(o.n);
            outboxAgeS = Math.round(o.age ?? 0);
            const [c] = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND state <> 'idle'`);
            pg = Number(c.n);
        } catch {
            /* amostra perdida */
        }
        windows.push({
            t: Math.round((now - start) / 1000),
            lagMax: Math.round(lagMax),
            lagP99: Math.round(lagP99 * 10) / 10,
            cpu: Math.round(((cpu.user + cpu.system) / 1000 / wall) * 1000) / 10,
            rssMb: Math.round(mem.rss / 1048576),
            extMb: Math.round((mem.external + mem.arrayBuffers) / 1048576),
            inflight: inflight.size,
            oldestMs: inflight.size ? Math.round(now - Math.min(...inflight.values())) : 0,
            outbox,
            outboxAgeS,
            pg,
            offered,
            done: inWin.length,
            errors: inWin.filter((s) => s.outcome === "error").length,
            ackP99: pct(inWin.map((s) => s.ack - s.sched), 99),
        });
    }, WINDOW * 1000);

    // laço aberto: cada interação dispara no horário planejado, sem esperar a anterior
    let seq = 0;
    const pending: Promise<void>[] = [];
    for (const p of plan) {
        const id = seq++;
        pending.push(
            new Promise<void>((resolve) => {
                setTimeout(async () => {
                    const sched = start + p.at * 1000;
                    inflight.set(id, sched);
                    let ack = 0;
                    let outcome: Sample["outcome"] = "ok";
                    let note: string | undefined;
                    try {
                        await isUserBlacklisted(client, p.user.id); // o que o router faz antes de poder confirmar a interação
                        ack = performance.now();
                        await ops[p.kind](p.user, p.r);
                    } catch (e) {
                        if (!ack) ack = performance.now();
                        outcome = e instanceof Refusal ? "refused" : "error";
                        note = e instanceof Error ? e.message.replace(/\s+/g, " ").slice(-120) : String(e);
                    }
                    samples.push({ kind: p.kind, sched, ack, done: performance.now(), outcome, note });
                    inflight.delete(id);
                    resolve();
                }, p.at * 1000);
            }),
        );
    }
    await sleep(duration * 1000);
    const doneAtStop = samples.length;
    const drainStart = performance.now();
    const drained = await Promise.race([Promise.all(pending).then(() => true), sleep(120_000).then(() => false)]);
    const drainMs = Math.round(performance.now() - drainStart);
    clearInterval(windowTimer);
    loop.disable();
    await sleep(500);
    const problems = await reconcile(db).catch((e: Error) => [`reconciliação falhou: ${e.message}`]);
    const outboxLeft = await db.dreemycompetitions_outbox.count({ where: { status: { not: "sent" } } });
    const memAfter = process.memoryUsage();
    await schema.drop();

    const measured = samples.filter((s) => s.sched >= start + warm * 1000);
    const offeredMeasured = plan.filter((p) => p.at >= warm).length;
    const byKind = (k: OpKind) => measured.filter((s) => s.kind === k);
    const errors = measured.filter((s) => s.outcome === "error");
    const mw = windows.filter((w) => w.t > warm);
    const two = (f: (w: Win) => boolean) => mw.some((w, i) => i > 0 && f(w) && f(mw[i - 1]));
    const last3 = mw.slice(-3);
    const growing = last3.length === 3 && last3[0].inflight < last3[1].inflight && last3[1].inflight < last3[2].inflight && last3[0].oldestMs < last3[1].oldestMs && last3[1].oldestMs < last3[2].oldestMs;
    const outboxGrowing = last3.length === 3 && last3[0].outbox < last3[1].outbox && last3[1].outbox < last3[2].outbox && last3[0].outboxAgeS < last3[1].outboxAgeS && last3[1].outboxAgeS < last3[2].outboxAgeS;
    const violations: string[] = [];
    if (problems.length) violations.push(`integridade: ${problems.slice(0, 3).join("; ")}`);
    if (two((w) => w.rssMb > MEM_MB * 0.8)) violations.push("RSS > 80% da memória declarada em 2 janelas");
    if (two((w) => w.cpu > 90 * CPU_QUOTA)) violations.push("CPU > 90% da quota em 2 janelas");
    if (two((w) => w.done > 0 && w.errors / w.done > 0.01)) violations.push("erro inesperado > 1% em 2 janelas");
    if (two((w) => w.ackP99 >= 2000)) violations.push("confirmação p99 ≥ 2 s em 2 janelas");
    if (two((w) => w.lagP99 >= 250)) violations.push("event-loop lag p99 ≥ 250 ms em 2 janelas");
    if (growing) violations.push("backlog de interações crescendo nas 3 últimas janelas");
    if (outboxGrowing) violations.push("fila de avisos crescendo nas 3 últimas janelas");
    const completedDuring = measured.filter((s) => s.done <= start + duration * 1000).length;
    if (offeredMeasured && completedDuring / offeredMeasured < 0.95) violations.push(`concluiu ${(100 * completedDuring / offeredMeasured).toFixed(1)}% da carga oferecida (<95%)`);
    if (!drained) violations.push("não drenou em 120 s");

    const errorNotes = new Map<string, number>();
    for (const e of errors) errorNotes.set(e.note ?? "?", (errorNotes.get(e.note ?? "?") ?? 0) + 1);
    return {
        users: usersCount,
        rep,
        soakSeconds: soakSeconds ?? null,
        matches: matches.length,
        offered: offeredMeasured,
        completed: measured.length,
        completedDuring,
        doneAtStop,
        throughput: Math.round((completedDuring / (duration - warm)) * 100) / 100,
        refused: measured.filter((s) => s.outcome === "refused").length,
        errors: errors.length,
        errorNotes: [...errorNotes].sort((x, y) => y[1] - x[1]).slice(0, 5),
        ack: { p50: pct(measured.map((s) => s.ack - s.sched), 50), p95: pct(measured.map((s) => s.ack - s.sched), 95), p99: pct(measured.map((s) => s.ack - s.sched), 99) },
        service: Object.fromEntries((["query", "image", "match", "sheet", "market"] as OpKind[]).map((k) => [k, { n: byKind(k).length, p50: pct(byKind(k).map((s) => s.done - s.sched), 50), p95: pct(byKind(k).map((s) => s.done - s.sched), 95), p99: pct(byKind(k).map((s) => s.done - s.sched), 99) }])),
        peakRssMb: Math.round(peakRss / 1048576),
        rssAfterDrainMb: Math.round(memAfter.rss / 1048576),
        externalAfterDrainMb: Math.round((memAfter.external + memAfter.arrayBuffers) / 1048576),
        maxCpu: Math.max(0, ...mw.map((w) => w.cpu)),
        maxLagP99: Math.max(0, ...mw.map((w) => w.lagP99)),
        maxLag: Math.max(0, ...mw.map((w) => w.lagMax)),
        ackOver3s: measured.filter((s) => s.ack - s.sched >= 3000).length,
        maxPg: Math.max(0, ...mw.map((w) => w.pg)),
        drainMs,
        outboxLeft,
        discordCalls,
        violations,
        windows,
    };
}

async function main() {
    const users = Number(env("LOAD_USERS", "8"));
    const rep = Number(env("LOAD_REP", "1"));
    const soak = Number(env("LOAD_SOAK_S", "0"));
    const meta = {
        label: LABEL,
        date: new Date().toISOString(),
        node: process.version,
        host: { cpus: os.cpus().length, model: os.cpus()[0]?.model, totalMemMb: Math.round(os.totalmem() / 1048576), availableParallelism: os.availableParallelism() },
        declared: { cpuQuota: CPU_QUOTA, memMb: MEM_MB, pool: POOL, profile: PROFILE, cache: CACHE, discord: DISCORD, seed: SEED, warmS: WARM, measureS: MEASURE },
    };
    const run = await runLevel(users, rep, soak || undefined);
    mkdirSync("docs/auditoria-beta/evidencias/carga", { recursive: true });
    const file = `docs/auditoria-beta/evidencias/carga/${LABEL}-u${users}-r${rep}.json`;
    writeFileSync(file, JSON.stringify({ meta, run }, null, 1));
    console.log(
        `RESULT ${LABEL} u=${users} rep=${rep} partidas=${run.matches} oferecida=${run.offered} concluída=${run.completedDuring} tput=${run.throughput}/s ack p50/p95/p99=${run.ack.p50}/${run.ack.p95}/${run.ack.p99}ms ack>3s=${run.ackOver3s} img p95=${run.service.image.p95}ms match p95=${run.service.match.p95}ms cpu=${run.maxCpu}% lag99=${run.maxLagP99}ms lagmax=${run.maxLag}ms rss=${run.peakRssMb}MB erros=${run.errors} recusas=${run.refused} dreno=${run.drainMs}ms ${run.violations.length ? "VIOLAÇÕES: " + run.violations.join(" | ") : "estável"}`,
    );
    process.exit(run.violations.length ? 3 : 0);
}
main().catch((e) => {
    console.error("ERRO FATAL", e);
    process.exit(1);
});
