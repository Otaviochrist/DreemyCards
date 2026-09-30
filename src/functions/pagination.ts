export type Page<T> = { items: T[]; page: number; totalPages: number };

/** Fatia uma lista em páginas (índice a partir de 0), corrigindo páginas fora do intervalo. */
export function pageOf<T>(items: readonly T[], page: number, size: number): Page<T> {
    const totalPages = Math.max(1, Math.ceil(items.length / size));
    const current = Math.min(Math.max(0, Math.floor(page)), totalPages - 1);
    return { items: items.slice(current * size, (current + 1) * size), page: current, totalPages };
}
