import { AsyncLocalStorage } from "node:async_hooks";

type Sequence = { sample: number; skip: number; values: number[]; cursor: number };
const sequences = new AsyncLocalStorage<Sequence>();

/** Memoriza cada dado da ação; dados diferentes continuam sendo sorteados independentemente. */
export function sequenceRandom(): number {
    const sequence = sequences.getStore();
    if (!sequence) return Math.random();
    const index = sequence.cursor++;
    if (index >= sequence.values.length) sequence.values.push(index === sequence.skip ? sequence.sample : Math.random());
    return sequence.values[index];
}

export function withRandomSample<T>(sample: number, skip: number, run: () => Promise<T>): Promise<T> {
    return sequences.run({ sample, skip, values: [], cursor: 0 }, run);
}

export function currentRandomSample(): number | undefined {
    return sequences.getStore()?.sample;
}

/** Captura o cursor antes do retry; apenas o commit avança o contexto externo. */
export function replayRandomSequence<T>(run: () => Promise<T>): () => Promise<T> {
    const parent = sequences.getStore();
    if (!parent) return run;
    const cursor = parent.cursor;
    return async () => {
        const attempt = { ...parent, cursor };
        const result = await sequences.run(attempt, run);
        parent.cursor = attempt.cursor;
        return result;
    };
}
