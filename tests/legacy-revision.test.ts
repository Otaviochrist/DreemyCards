import type DreemyClient from "../src/client";
import { saveMatch } from "../src/rp/store";
import { kickoffState, type MatchState } from "../src/rp/types";
import { gameFingerprint } from "../src/rp/stateRevision";

function harness(initial: MatchState) {
    let row = { uuid: "legacy", state: structuredClone(initial), updatedAt: new Date(1) };
    const findUnique = jest.fn(async () => structuredClone(row));
    const updateMany = jest.fn(async ({ where, data }: { where: { updatedAt: Date }; data: { state: MatchState } }) => {
        if (where.updatedAt.getTime() !== row.updatedAt.getTime()) return { count: 0 };
        row = { ...row, state: structuredClone(data.state), updatedAt: new Date(row.updatedAt.getTime() + 1) };
        return { count: 1 };
    });
    return {
        client: { prisma: { dreemyrp_lives: { findUnique, updateMany } } } as unknown as DreemyClient,
        current: () => row,
        findUnique,
        updateMany,
    };
}
function priorGoal() {
    const state = kickoffState("f", 0);
    state.humanGoals = 1;
    state.overview!.events.push({
        seq: 1,
        half: 1,
        turn: 1,
        side: "home",
        kind: "goal",
        actorId: "a",
        goalScore: { home: 1, away: 0 },
        goalNotification: { status: "pending", createdAt: 1, nextAt: 0, attempts: 1 },
    });
    state.overview!.goalNotificationsPending = true;
    return state;
}
it("rejeita snapshot antigo sem regredir o placar", async () => {
    const before = kickoffState("f", 0),
        h = harness(before);
    h.current().state.humanGoals = 2;
    await expect(saveMatch(h.client, "legacy", { ...before, humanGoals: 1 }, before)).rejects.toThrow("O jogo mudou");
    expect(h.current().state.humanGoals).toBe(2);
    expect(h.updateMany).not.toHaveBeenCalled();
});
it("preserva publicação já enviada ao salvar uma ação compatível", async () => {
    const before = priorGoal();
    before.overview!.publicationClaim = { token: "old", at: 1 };
    const h = harness(before);
    h.current().state.overview!.events[0].goalNotification = { status: "sent", messageId: "msg", createdAt: 1, nextAt: 0, attempts: 2 };
    delete h.current().state.overview!.publicationClaim;
    const target = { ...structuredClone(before), sector: 5 };
    await saveMatch(h.client, "legacy", target, before);
    expect(h.current().state.sector).toBe(5);
    expect(h.current().state.overview!.events[0].goalNotification).toMatchObject({ status: "sent", messageId: "msg" });
    expect(h.current().state.overview!.publicationClaim).toBeUndefined();
    expect(h.current().state.overview!.goalNotificationsPending).toBe(false);
});
it("retenta somente a persistência quando a atualização concorrente é de entrega", async () => {
    const before = priorGoal(),
        h = harness(before);
    let operations = 0;
    const computed = { ...structuredClone(before), sector: ++operations + 4 };
    h.updateMany.mockImplementationOnce(async () => {
        h.current().state.overview!.events[0].goalNotification!.status = "sent";
        h.current().updatedAt = new Date(2);
        return { count: 0 };
    });
    await saveMatch(h.client, "legacy", computed, before);
    expect(operations).toBe(1);
    expect(h.updateMany).toHaveBeenCalledTimes(2);
    expect(h.current().state.sector).toBe(5);
    expect(h.current().state.overview!.events[0].goalNotification!.status).toBe("sent");
});
it("conflito com uma nova ação não é reexecutado por cima do jogo", async () => {
    const before = kickoffState("f", 0),
        h = harness(before);
    h.updateMany.mockImplementationOnce(async () => {
        h.current().state.humanGoals = 3;
        h.current().updatedAt = new Date(2);
        return { count: 0 };
    });
    await expect(saveMatch(h.client, "legacy", { ...before, sector: 5 }, before)).rejects.toThrow("O jogo mudou");
    expect(h.current().state.humanGoals).toBe(3);
    expect(h.updateMany).toHaveBeenCalledTimes(1);
});
it("comparação semântica ignora ordem das chaves mas mantém posse e regras", () => {
    const state = priorGoal(),
        reordered = Object.fromEntries(Object.entries(state).reverse()) as MatchState;
    expect(gameFingerprint(state)).toBe(gameFingerprint(reordered));
    reordered.possession = "npc";
    expect(gameFingerprint(state)).not.toBe(gameFingerprint(reordered));
});
