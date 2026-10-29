import type DreemyClient from "../src/client";
import { processGoalQueue, goalPublicationReady } from "../src/rp/goalPublisher";
import { streetKickoffState, type MatchState } from "../src/rp/types";
jest.mock("../src/rp/goalUi", () => ({
    ...jest.requireActual("../src/rp/goalUi"),
    goalPayload: jest.fn(async () => ({ embeds: [], files: [] })),
}));
function game(i: number, blocked: "delay" | "claim" | "failed" | null) {
    const state = streetKickoffState(`g${String(i).padStart(3, "0")}`, "a", "b", ["a"], ["b"], 0);
    state.overviewContext = { guildId: "g", channelId: "c", homeName: "Casa", awayName: "Fora" };
    state.overview!.goalNotificationsPending = true;
    state.overview!.events = [
        {
            seq: 1,
            half: 1,
            turn: 1,
            side: "home",
            kind: "goal",
            actorId: "a",
            goalScore: { home: 1, away: 0 },
            goalNotification: {
                status: blocked === "failed" ? "failed" : "pending",
                attempts: 0,
                createdAt: Date.now(),
                nextAt: blocked === "delay" ? Date.now() + 240000 : 0,
                ...(blocked === "claim" ? { claim: { token: "other", at: Date.now() } } : {}),
            },
        },
    ];
    return { uuid: state.scheduledId, state: state as MatchState, updatedAt: new Date(i + 1), status: "live" };
}
it.each(["street", "legacy"] as const)("fila %s encontra trabalho pronto depois de 50 itens indisponíveis", async (kind) => {
    const rows = Array.from({ length: 51 }, (_, i) => game(i, i === 50 ? null : i % 3 === 0 ? "claim" : i % 3 === 1 ? "delay" : "failed"));
    const findMany = jest.fn(async ({ where, take }: { where: { uuid?: { gt: string } }; take: number }) =>
        rows
            .filter((row) => !where.uuid || row.uuid > where.uuid.gt)
            .slice(0, take)
            .map((row) => structuredClone(row)),
    );
    const findUnique = jest.fn(async ({ where }: { where: { uuid: string } }) =>
        structuredClone(rows.find((row) => row.uuid === where.uuid)),
    );
    const updateMany = jest.fn(async ({ where, data }: { where: { uuid: string; updatedAt: Date }; data: { state: MatchState } }) => {
        const row = rows.find((row) => row.uuid === where.uuid)!;
        if (row.updatedAt.getTime() !== where.updatedAt.getTime()) return { count: 0 };
        row.state = structuredClone(data.state);
        row.updatedAt = new Date(row.updatedAt.getTime() + 1);
        return { count: 1 };
    });
    const model = { findMany, findUnique, updateMany },
        send = jest.fn(async () => ({ id: "delivered" }));
    const client = {
        prisma: { dreemyrp_street_matches: model, dreemyrp_lives: model },
        channels: { fetch: async () => ({ isSendable: () => true, send }) },
    } as unknown as DreemyClient;
    await processGoalQueue(client, kind);
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(rows[50].state.overview!.events[0].goalNotification!.status).toBe("sent");
    expect(updateMany.mock.calls.every(([args]) => args.where.uuid === rows[50].uuid)).toBe(true);
});
it("mantém ordem de gols dentro da partida mesmo se o segundo já estiver pronto", () => {
    const state = game(0, "delay").state,
        second = structuredClone(state.overview!.events[0]);
    second.seq = 2;
    second.goalNotification!.nextAt = 0;
    state.overview!.events.push(second);
    expect(goalPublicationReady(state)).toBe(false);
});
