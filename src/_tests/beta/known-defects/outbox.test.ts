/**
 * DEFEITO CONHECIDO (auditoria completa de 2026-11-13). Este teste afirma o defeito que ainda existe,
 * não o comportamento desejado: quem corrigir o defeito deve inverter a asserção junto com a correção.
 */
import { drainOutbox } from "../../../competitions/outbox";
import { fixtureClient } from "../fixtures";
import { notice } from "../competition-fixtures";

let env: ReturnType<typeof fixtureClient>;
beforeEach(() => {
    env = fixtureClient();
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(async () => {
    jest.clearAllTimers();
    jest.useRealTimers();
    await env.client.destroy();
    await env.prisma.$disconnect();
    jest.restoreAllMocks();
});

test("R08 [defeito conhecido]: timeout da outbox não cancela o envio que completa depois", async () => {
    const outbox = env.prisma.dreemycompetitions_outbox;
    jest.spyOn(outbox, "updateMany").mockResolvedValue({ count: 1 });
    jest.spyOn(outbox, "findMany").mockResolvedValue([notice()]);
    const update = jest.spyOn(outbox, "update").mockResolvedValue(notice());
    let delivered = false;
    const task = drainOutbox(
        env.client,
        async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
            delivered = true;
            return { messageId: "late" };
        },
        10,
    );
    await jest.advanceTimersByTimeAsync(11);
    await task;
    const statuses = () => update.mock.calls.map(([args]) => args.data.status);
    expect(delivered).toBe(false);
    expect(statuses()).toContain("pending");
    await jest.advanceTimersByTimeAsync(100);
    expect(delivered).toBe(true);
    expect(statuses()).not.toContain("sent");
});
