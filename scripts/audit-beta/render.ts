/** Auditoria beta — custo isolado de renderização Canvas e bloqueio do event loop. Sem banco, sem rede. */
import { performance } from "node:perf_hooks";
import { streetKickoffState, type MatchState, type StreetMatchState } from "../../src/rp/types";
import { advanceBotAction } from "../../src/rp/streetBots";
import { newOverview } from "../../src/rp/matchOverview";
import { matchDetailPage, matchSummaryPage } from "../../src/ui/matchMomentum";
import { roundPoster } from "../../src/ui/roundPoster";
import { renderLineup } from "../../src/ui/lineupImage";
import { competitionTable } from "../../src/ui/competitionTable";
import { SERIE_A_CLUBS } from "../../src/config/serieA";

function ended(seed: number): MatchState {
    let a = seed;
    const rnd = () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let st: StreetMatchState = streetKickoffState(`r${seed}`, "npc:home", "npc:away", [], [], 2);
    st.overview = newOverview();
    for (let i = 0; i < 400 && st.phase !== "ended"; i++) {
        const r = advanceBotAction(st, [], rnd, Date.now() + 1e9);
        if (!r) break;
        st = { ...r.state, lastBotActionAt: 0 };
    }
    st.overviewContext = { guildId: "g", channelId: "c", homeName: "Palmeiras", awayName: "Flamengo" };
    return st;
}
async function measure(name: string, fn: (i: number) => Promise<Buffer>, n = 8) {
    const times: number[] = [];
    const blocks: number[] = [];
    let bytes = 0;
    for (let i = 0; i < n; i++) {
        let last = performance.now();
        let maxGap = 0;
        const timer = setInterval(() => {
            const now = performance.now();
            maxGap = Math.max(maxGap, now - last - 5);
            last = now;
        }, 5);
        const t = performance.now();
        const cpu0 = process.cpuUsage();
        const buf = await fn(i);
        const wall = performance.now() - t;
        const cpu = process.cpuUsage(cpu0);
        await new Promise((r) => setTimeout(r, 15));
        clearInterval(timer);
        times.push(wall);
        blocks.push(maxGap);
        bytes = buf.length;
        if (i === n - 1) console.log(`${name.padEnd(34)} parede ms: ${times.map((x) => Math.round(x)).join(",")} · maior bloqueio do event loop ms: ${blocks.map((x) => Math.round(x)).join(",")} · cpu última=${Math.round((cpu.user + cpu.system) / 1000)}ms · ${Math.round(bytes / 1024)} KB`);
    }
    const sorted = [...times].sort((a, b) => a - b);
    return { name, medianMs: Math.round(sorted[Math.floor(n / 2)]), maxBlockMs: Math.round(Math.max(...blocks)), medianBlockMs: Math.round([...blocks].sort((a, b) => a - b)[Math.floor(n / 2)]), kb: Math.round(bytes / 1024) };
}
async function main() {
    const fixed = ended(1);
    const rows = SERIE_A_CLUBS.slice(0, 20).map((name, i) => ({ id: String(i), name, crestUrl: null, played: 10, wins: 5, draws: 2, losses: 3, goalsFor: 12, goalsAgainst: 9, goalDifference: 3, points: 17, position: i + 1 }));
    const results = [
        await measure("overview resumo (cache frio)", (i) => matchSummaryPage(ended(100 + i), 0)),
        await measure("overview resumo (cache quente)", () => matchSummaryPage(fixed, 0)),
        await measure("overview estatísticas (frio)", (i) => matchDetailPage(ended(200 + i), "stats", 0)),
        await measure("overview eventos (frio)", (i) => matchDetailPage(ended(300 + i), "events", 0)),
        await measure("pôster da rodada", (i) => roundPoster(1 + i, Array.from({ length: 10 }, (_, k) => ({ home: SERIE_A_CLUBS[2 * k], away: SERIE_A_CLUBS[2 * k + 1], score: { home: k % 3, away: i % 3 } })))),
        await measure("escalação /time (vazia)", () => renderLineup({ p: ["000000", "000000"], ca: "000000", mc: ["000000", "000000", "000000"], gol: "000000", zag: ["000000", "000000", "000000", "000000"] } as never, "Time", 80)),
        await measure("tabela de classificação", () => competitionTable({ title: "Brasileirão", subtitle: "2026", round: "Rodada 10", rows: rows as never, zones: [] })).catch((e) => ({ name: "tabela de classificação", error: String(e).slice(0, 120) })),
    ];
    console.log("JSON " + JSON.stringify({ node: process.version, pinned: process.env.AUDIT_PINNED ?? "não", rssMb: Math.round(process.memoryUsage().rss / 1048576), results }));
}
main();
