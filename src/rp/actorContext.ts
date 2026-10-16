import { AsyncLocalStorage } from "node:async_hooks";

export type SelectedActor = { matchId: string; characterId: string; userId: string; revision: number; targetId?: string };
const selection = new AsyncLocalStorage<SelectedActor>();
export const selectedActor = (): SelectedActor | undefined => selection.getStore();
export const actingId = (userId: string): string => selection.getStore()?.characterId ?? userId;
export function withSelectedActor<T>(actor: SelectedActor, run: () => T): T {
    return selection.run(actor, run);
}
