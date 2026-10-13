import { AsyncLocalStorage } from "node:async_hooks";
const rolls = new AsyncLocalStorage<{ sample: number; consumed: boolean; skip: number }>();
/** Reutiliza apenas o sorteio feito ao clicar; os outros dados continuam independentes. */
export function actionRandom(): number {
    const roll = rolls.getStore();
    if (roll && !roll.consumed) {
        if (roll.skip > 0) {
            roll.skip--;
            return Math.random();
        }
        roll.consumed = true;
        return roll.sample;
    }
    return Math.random();
}
export async function withActionRoll<T>(sample: number, skip: number, run: () => Promise<T>): Promise<T> {
    return rolls.run({ sample, skip, consumed: false }, run);
}

export function currentActionSample(): number | undefined {
    return rolls.getStore()?.sample;
}
