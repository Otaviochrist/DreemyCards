// Revisor 2 — RSS anônimo após renderizar pôsteres (processo só com o módulo de pôster).
const fs = require("node:fs");
const { SERIE_A_CLUBS } = require("../../../dist/config/serieA.js");
const { roundPoster } = require("../../../dist/ui/roundPoster.js");
const st = (tag) => { const s = fs.readFileSync("/proc/self/status", "utf8"); const p = (k) => Math.round(Number(s.match(new RegExp(k + ":\\s+(\\d+)"))[1]) / 1024); console.log(`${tag}: VmRSS=${p("VmRSS")}MB RssAnon=${p("RssAnon")}MB RssFile=${p("RssFile")}MB VmHWM=${p("VmHWM")}MB`); };
(async () => {
    const all = Array.from({ length: 10 }, (_, i) => ({ home: SERIE_A_CLUBS[i * 2], away: SERIE_A_CLUBS[i * 2 + 1] }));
    st("antes");
    for (let i = 1; i <= 2; i++) { await roundPoster(i, all); st(`apos render ${i}`); }
})();
