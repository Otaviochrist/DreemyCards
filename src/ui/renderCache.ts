import { createHash } from "node:crypto";

export type RenderCacheOptions = { ttlMs: number; maxEntries: number; maxBytes: number };
export type RenderCache = {
    /** Devolve a imagem do cache ou a renderiza; `parts` (serializável) identifica o conteúdo. */
    get(parts: unknown, render: () => Promise<Buffer>): Promise<Buffer>;
    clear(): void;
};

type Entry = { expires: number; image: Promise<Buffer>; bytes: number };

/**
 * Fila de renderização do processo, compartilhada por todos os caches: no máximo uma tela grande
 * viva por vez (teto de memória do host), mesmo entre pôster e tabela.
 */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Cache de imagens por conteúdo, com TTL, limite de entradas e de bytes (LRU por reinserção).
 * Pedidos iguais em voo compartilham a mesma promessa; uma falha não fica guardada e não trava a fila.
 */
export function createRenderCache({ ttlMs, maxEntries, maxBytes }: RenderCacheOptions): RenderCache {
    const entries = new Map<string, Entry>();
    let totalBytes = 0;

    const drop = (key: string): void => {
        const entry = entries.get(key);
        if (!entry) return;
        entries.delete(key);
        totalBytes -= entry.bytes;
    };
    const trim = (now: number): void => {
        for (const [key, entry] of entries) {
            if (entries.size <= maxEntries && totalBytes <= maxBytes && entry.expires > now) break;
            drop(key);
        }
    };

    return {
        get(parts, render) {
            const key = createHash("sha1").update(JSON.stringify(parts)).digest("hex");
            const now = Date.now();
            const hit = entries.get(key);
            if (hit && hit.expires > now) {
                entries.delete(key);
                entries.set(key, hit);
                return hit.image;
            }
            drop(key);
            const image = queue.then(render);
            queue = image.catch(() => undefined);
            const entry: Entry = { expires: now + ttlMs, image, bytes: 0 };
            entries.set(key, entry);
            image.then(
                (buffer) => {
                    // Os bytes só são conhecidos ao resolver; a entrada pode ter sido despejada nesse meio tempo.
                    if (entries.get(key) !== entry) return;
                    entry.bytes = buffer.length;
                    totalBytes += buffer.length;
                    trim(Date.now());
                },
                () => {
                    if (entries.get(key) === entry) drop(key);
                },
            );
            trim(now);
            return image;
        },
        clear() {
            entries.clear();
            totalBytes = 0;
        },
    };
}
