// Revisor 2 — achado 6: bloqueio do event loop por roundPoster (10 jogos, 20 clubes da Série A).
import { monitorEventLoopDelay } from "node:perf_hooks";
import { SERIE_A_CLUBS } from "../../../src/config/serieA";
import { roundPoster } from "../../../src/ui/roundPoster";
async function main() {
    const matches = Array.from({ length: 10 }, (_, i) => ({ home: SERIE_A_CLUBS[i * 2], away: SERIE_A_CLUBS[i * 2 + 1] }));
    let last = performance.now(), maxGap = 0, ticks = 0;
    const timer = setInterval(() => {
        const now = performance.now();
        maxGap = Math.max(maxGap, now - last);
        last = now;
        ticks++;
    }, 5);
    const h = monitorEventLoopDelay({ resolution: 5 });
    h.enable();
    for (let run = 1; run <= 5; run++) {
        maxGap = 0; ticks = 0; last = performance.now(); h.reset();
        const cpu = process.cpuUsage();
        const t = performance.now();
        const png = await roundPoster(7, matches);
        const wall = performance.now() - t;
        await new Promise((r) => setTimeout(r, 30));
        const c = process.cpuUsage(cpu);
        console.log(`render ${run}: parede=${wall.toFixed(0)}ms maiorBloqueio(setInterval 5ms)=${maxGap.toFixed(0)}ms ticksDurante=${ticks} histMax=${(h.max / 1e6).toFixed(0)}ms cpuUser=${(c.user / 1000).toFixed(0)}ms bytes=${png.length}`);
    }
    // 3 jogos, para ver se o custo escala com escudos
    maxGap = 0; last = performance.now();
    const t = performance.now();
    await roundPoster(7, matches.slice(0, 3));
    console.log(`3 jogos: parede=${(performance.now() - t).toFixed(0)}ms maiorBloqueio=${maxGap.toFixed(0)}ms`);
    clearInterval(timer);
}
void main();
