/** Auditoria beta — TASK-012 (rate limit): Redis disponível, indisponível e "reinício" (processo novo). */
import { performance } from "node:perf_hooks";
import { checkRateLimit } from "../../src/security/rateLimit.redis";

async function main() {
    const mode = process.env.AUDIT_MODE ?? "?";
    const user = process.env.AUDIT_USER ?? "u1";
    const times: number[] = [];
    const allowed: boolean[] = [];
    for (let i = 0; i < 6; i++) {
        const t = performance.now();
        const r = await checkRateLimit({ action: "audit-time", userId: user, limit: 1, windowMs: 10_000 });
        times.push(Math.round(performance.now() - t));
        allowed.push(r.allowed);
    }
    // 20 chamadas simultâneas de outro usuário: exatamente 1 pode passar
    const burst = await Promise.all(Array.from({ length: 20 }, () => checkRateLimit({ action: "audit-burst", userId: user + "-b", limit: 1, windowMs: 10_000 })));
    console.log(`RESULT modo=${mode} latências_ms=${times.join(",")} permitido=${allowed.map((x) => (x ? 1 : 0)).join("")} rajada_permitidas=${burst.filter((x) => x.allowed).length}/20`);
    process.exit(0);
}
main();
