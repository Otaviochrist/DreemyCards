// Revisor 2 — achado 5: latência de checkRateLimit com Redis configurado e fora do ar.
const url = process.argv[2] ?? "redis://127.0.0.1:1";
process.env.REDIS_URL = url;
async function main() {
    const { checkRateLimit } = await import("../../../src/security/rateLimit.redis");
    const out: string[] = [];
    for (let i = 0; i < 5; i++) {
        const t = performance.now();
        const r = await checkRateLimit({ action: "time", userId: `r2-${process.pid}-${i}`, limit: 1, windowMs: 10_000 });
        out.push(`#${i + 1} ${(performance.now() - t).toFixed(0)}ms allowed=${r.allowed}`);
    }
    console.log(url, "sequenciais:", out.join(" | "));
    const t = performance.now();
    const par = await Promise.all(
        Array.from({ length: 5 }, async (_, i) => {
            const s = performance.now();
            await checkRateLimit({ action: "match", userId: `r2p-${process.pid}-${i}`, limit: 1, windowMs: 15_000 });
            return (performance.now() - s).toFixed(0);
        }),
    );
    console.log(url, "5 simultâneas (ms):", par.join(", "), "total", (performance.now() - t).toFixed(0));
    process.exit(0);
}
void main();
