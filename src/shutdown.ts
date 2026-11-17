export const SHUTDOWN_STEP_MS = 3_000;
export const SHUTDOWN_HARD_MS = 5_000;

export interface ShutdownStep {
    name: string;
    run: () => unknown;
}

async function withLimit(step: ShutdownStep, ms: number): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    try {
        await Promise.race([
            Promise.resolve().then(step.run),
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new Error(`excedeu ${ms} ms`)), ms);
            }),
        ]);
    } catch (error) {
        // Uma etapa que falha não impede as seguintes.
        console.error(`[shutdown] ${step.name}:`, error instanceof Error ? error.message : error);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/**
 * Encerra em ordem (Discord, Redis, banco), cada etapa com limite de tempo, e sai antes do `SHUTDOWN_HARD_MS`.
 * O banco desfaz sozinho transações cortadas; fechar o pool evita conexão presa até o timeout do servidor (A-14).
 */
export function installShutdown(
    steps: ShutdownStep[],
    exit: (code: number) => void = (code) => process.exit(code),
    stepMs = SHUTDOWN_STEP_MS,
    hardMs = SHUTDOWN_HARD_MS,
) {
    let running: Promise<void> | null = null;
    const shutdown = (signal: string): Promise<void> => {
        if (running) return running;
        console.log(`[shutdown] ${signal} recebido; encerrando.`);
        const hard = setTimeout(() => {
            console.error("[shutdown] tempo esgotado; saindo à força.");
            exit(1);
        }, hardMs);
        hard.unref();
        running = (async () => {
            for (const step of steps) await withLimit(step, stepMs);
            clearTimeout(hard);
            exit(0);
        })();
        return running;
    };
    for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => void shutdown(signal));
    return shutdown;
}
