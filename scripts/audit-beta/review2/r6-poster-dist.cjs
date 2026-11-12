// Revisor 2 — achado 6 com o JS compilado (dist/), sem tsx.
const { SERIE_A_CLUBS } = require("../../../dist/config/serieA.js");
const { roundPoster } = require("../../../dist/ui/roundPoster.js");
(async () => {
    const all = Array.from({ length: 10 }, (_, i) => ({ home: SERIE_A_CLUBS[i * 2], away: SERIE_A_CLUBS[i * 2 + 1] }));
    let last = performance.now(), maxGap = 0;
    const timer = setInterval(() => { const n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n; }, 5);
    for (const [label, m] of [["10 jogos", all], ["10 jogos", all], ["10 jogos", all], ["3 jogos", all.slice(0, 3)], ["1 jogo", all.slice(0, 1)]]) {
        maxGap = 0; last = performance.now();
        const t = performance.now();
        await roundPoster(7, m);
        const wall = performance.now() - t;
        await new Promise((r) => setTimeout(r, 30));
        console.log(`dist ${label}: parede=${wall.toFixed(0)}ms maiorBloqueio=${maxGap.toFixed(0)}ms rssMb=${Math.round(process.memoryUsage().rss / 1048576)}`);
    }
    clearInterval(timer);
})();
