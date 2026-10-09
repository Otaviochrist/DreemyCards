import type { PrismaClient } from "@prisma/client";
import { processPayroll } from "./clubs";

const started = new WeakSet<PrismaClient>();

export function startPayroll(db: PrismaClient): void {
    if (started.has(db)) return;
    started.add(db);
    let running = false;
    const run = async () => {
        if (running) return;
        running = true;
        try {
            const count = await processPayroll(db);
            if (count) console.log(`[economia] ${count} folha(s) semanal(is) processada(s).`);
        } catch (error) {
            console.error("[economia] Falha na folha; o próximo ciclo tentará novamente:", error);
        } finally {
            running = false;
        }
    };
    void run();
    setInterval(() => void run(), 60_000).unref();
}
