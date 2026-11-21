import { NationalityError } from "./nationalityError";

/** Espera máxima na fila do processo. A interação já foi adiada, então há folga além dos 3 s do Discord. */
export const CREATION_QUEUE_WAIT_MS = 30_000;
/** Acima disto a fila recusa na hora, para não acumular promessas sem limite. */
export const CREATION_QUEUE_MAX = 40;
export const BUSY_MESSAGE = "Muitas fichas estão sendo concluídas agora. Tente confirmar sua habilidade novamente em instantes.";
const creationQueues = new Map<string, { tail: Promise<void>; waiting: number }>();

/**
 * Uma conclusão por vez para cada seleção, em ordem de chegada. Quem espera não abre transação,
 * então um surto de fichas não ocupa o pool de conexões do banco.
 */
export async function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
    const queue = creationQueues.get(key) ?? { tail: Promise.resolve(), waiting: 0 };
    if (queue.waiting >= CREATION_QUEUE_MAX) throw new NationalityError(BUSY_MESSAGE);
    creationQueues.set(key, queue);
    const previous = queue.tail;
    let release!: () => void;
    queue.tail = previous.then(() => new Promise<void>((resolve) => (release = resolve)));
    queue.waiting++;
    let timer: NodeJS.Timeout | undefined;
    const arrived = await Promise.race([
        previous.then(() => true),
        new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), CREATION_QUEUE_WAIT_MS))),
    ]);
    clearTimeout(timer);
    try {
        // Quem desiste libera a própria vez; os seguintes continuam esperando quem está na frente.
        if (!arrived) throw new NationalityError(BUSY_MESSAGE);
        return await work();
    } finally {
        // `release` só existe depois que a vez anterior terminou; até lá a liberação fica agendada.
        void previous.then(() => release());
        if (--queue.waiting === 0 && creationQueues.get(key) === queue) creationQueues.delete(key);
    }
}

export function clearCreationQueues(): void {
    creationQueues.clear();
}
