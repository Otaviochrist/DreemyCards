// Medição local limitada: renderizador real, sem rede/banco/Discord e sem alteração de imagens.
require("tsx/cjs");
const fs = require("node:fs");
const { performance } = require("node:perf_hooks");
const { competitionTable } = require("../../src/ui/competitionTable.ts");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rows = Array.from({ length: 20 }, (_, i) => ({
    position: i + 1,
    team: { uuid: `audit-${i}`, name: `Equipe de auditoria ${i + 1}`, crestUrl: null },
    pts: 60 - i,
    played: 30,
    won: 20 - i,
    gd: 25 - i,
}));
async function sample(concurrency, preseason) {
    const delays = [];
    let last = performance.now();
    const heartbeat = setInterval(() => {
        const now = performance.now();
        delays.push(Math.max(0, now - last - 5));
        last = now;
    }, 5);
    await wait(15);
    const start = performance.now();
    const buffers = await Promise.all(
        Array.from({ length: concurrency }, () =>
            competitionTable({
                title: "Auditoria",
                subtitle: "Medição local",
                round: "Rodada 30",
                rows,
                zones: [],
                preseason,
            }),
        ),
    );
    const elapsedMs = performance.now() - start;
    await wait(15);
    clearInterval(heartbeat);
    delays.sort((a, b) => a - b);
    return {
        concurrency,
        preseason,
        elapsedMs: Math.round(elapsedMs),
        maxHeartbeatDelayMs: Math.round(delays.at(-1)),
        p99HeartbeatDelayMs: Math.round(delays[Math.min(delays.length - 1, Math.floor(delays.length * 0.99))]),
        rssAfterMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
        bytes: buffers.map((b) => b.length),
    };
}
(async () => {
    const measurements = [];
    for (const [n, preseason] of [
        [1, false],
        [1, true],
        [4, true],
    ])
        measurements.push(await sample(n, preseason));
    const result = {
        node: process.version,
        platform: process.platform,
        measuredAt: new Date().toISOString(),
        caveat: "Windows, CPU sem limite; sem banco, rede e Discord. Mede apenas renderização de tabela, não capacidade de usuários.",
        measurements,
    };
    fs.writeFileSync("docs/auditoria-completa-2026-11-13-render.json", JSON.stringify(result, null, 2) + "\n");
    console.log(JSON.stringify(result, null, 2));
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
