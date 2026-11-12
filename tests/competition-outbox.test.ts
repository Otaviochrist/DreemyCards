import type DreemyClient from "../src/client";
import {
    OUTBOX_BATCH,
    OUTBOX_MAX_ATTEMPTS,
    OUTBOX_STALE_MS,
    PermanentDeliveryError,
    classifyDeliveryError,
    drainOutbox,
    retryDelayMs,
    type OutboxDeliver,
} from "../src/competitions/outbox";

type Row = {
    uuid: string;
    sourceKey: string;
    channelId: string;
    payload: unknown;
    messageId: string | null;
    status: string;
    createdAt: Date;
    sentAt: Date | null;
    claimedAt: Date | null;
    attempts: number;
    nextAttemptAt: Date;
    lastError: string | null;
};
type Where = Record<string, unknown>;

function test(row: Row, where: Where = {}): boolean {
    return Object.entries(where).every(([key, expected]) => {
        if (key === "OR") return (expected as Where[]).some((branch) => test(row, branch));
        const value = row[key as keyof Row];
        if (expected === null || typeof expected !== "object" || expected instanceof Date) return value === expected;
        const cond = expected as { lt?: Date; lte?: Date; gte?: number };
        if (cond.lt) return value instanceof Date && value < cond.lt;
        if (cond.lte) return value instanceof Date && value <= cond.lte;
        if (cond.gte !== undefined) return (value as number) >= cond.gte;
        throw new Error(`Filtro não suportado no teste: ${key}`);
    });
}

function apply(row: Row, data: Record<string, unknown>) {
    for (const [key, value] of Object.entries(data)) {
        if (value && typeof value === "object" && "increment" in value) row.attempts += (value as { increment: number }).increment;
        else (row as Record<string, unknown>)[key] = value;
    }
}

function harness() {
    const rows: Row[] = [];
    let seq = 0;
    const outbox = {
        updateMany: async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
            const hit = rows.filter((row) => test(row, where));
            hit.forEach((row) => apply(row, data));
            return { count: hit.length };
        },
        update: async ({ where, data }: { where: { uuid: string }; data: Record<string, unknown> }) => {
            const row = rows.find((r) => r.uuid === where.uuid);
            if (!row) throw new Error("linha ausente");
            apply(row, data);
            return row;
        },
        findMany: async ({ where, take }: { where: Where; take: number }) =>
            rows
                .filter((row) => test(row, where))
                .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime())
                .slice(0, take)
                .map((row) => ({ ...row })),
    };
    const client = { prisma: { dreemycompetitions_outbox: outbox } } as unknown as DreemyClient;
    const add = (channelId: string, extra: Partial<Row> = {}) => {
        seq++;
        const row: Row = {
            uuid: `u${seq}`,
            sourceKey: `k${seq}`,
            channelId,
            payload: { content: "aviso" },
            messageId: null,
            status: "pending",
            createdAt: new Date(Date.now() - 60_000 + seq),
            sentAt: null,
            claimedAt: null,
            attempts: 0,
            nextAttemptAt: new Date(Date.now() - 60_000 + seq),
            lastError: null,
            ...extra,
        };
        rows.push(row);
        return row;
    };
    return { rows, client, add };
}

const unknownChannel = () => Object.assign(new Error("Unknown Channel"), { code: 10003 });
const deliverBy =
    (behavior: Record<string, () => Promise<{ messageId: string | null }>>): OutboxDeliver =>
    (_client, item) =>
        behavior[item.channelId]();

describe("fila de avisos de competição (A-02)", () => {
    let errorSpy: jest.SpyInstance;
    beforeEach(() => {
        errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    });
    afterEach(() => {
        errorSpy.mockRestore();
        jest.useRealTimers();
    });

    it("classifica erros definitivos e transitórios", () => {
        expect(classifyDeliveryError(unknownChannel())).toMatchObject({ permanent: true, channelWide: true });
        expect(classifyDeliveryError(Object.assign(new Error("Missing Permissions"), { code: 50013 }))).toMatchObject({
            permanent: true,
            channelWide: true,
        });
        expect(classifyDeliveryError(Object.assign(new Error("No record"), { code: "P2025" }))).toMatchObject({
            permanent: true,
            channelWide: false,
        });
        expect(classifyDeliveryError(new PermanentDeliveryError("payload inválido"))).toMatchObject({
            permanent: true,
            channelWide: false,
        });
        expect(classifyDeliveryError(new Error("ECONNRESET"))).toMatchObject({ permanent: false });
        expect(classifyDeliveryError(Object.assign(new Error("Internal"), { code: 500 }))).toMatchObject({ permanent: false });
    });

    it("cresce a espera até o teto de 30 minutos", () => {
        expect(retryDelayMs(1)).toBe(30_000);
        expect(retryDelayMs(2)).toBe(60_000);
        expect(retryDelayMs(4)).toBe(240_000);
        expect(retryDelayMs(20)).toBe(30 * 60_000);
    });

    it("reproduz o A-02: 12 avisos de um canal apagado não seguram o aviso válido", async () => {
        const h = harness();
        for (let i = 0; i < OUTBOX_BATCH; i++) h.add("apagado");
        const valid = h.add("ok");
        const deliver = jest.fn(
            deliverBy({
                apagado: async () => {
                    throw unknownChannel();
                },
                ok: async () => ({ messageId: "m1" }),
            }),
        );
        await drainOutbox(h.client, deliver);
        // Uma única chamada ao Discord basta para descartar o canal inteiro.
        expect(deliver).toHaveBeenCalledTimes(1);
        expect(
            h.rows.filter((r) => r.channelId === "apagado").every((r) => r.status === "failed" && r.lastError === "Unknown Channel"),
        ).toBe(true);
        await drainOutbox(h.client, deliver);
        expect(valid).toMatchObject({ status: "sent", messageId: "m1", attempts: 1, lastError: null });
        expect(deliver).toHaveBeenCalledTimes(2);
    });

    it("falha transitória sai da frente da fila e é descartada na oitava tentativa", async () => {
        jest.useFakeTimers({ now: new Date("2026-11-12T12:00:00Z") });
        const h = harness();
        const flaky = h.add("instavel");
        const valid = h.add("ok");
        const deliver = jest.fn(
            deliverBy({
                instavel: async () => {
                    throw new Error("503 Service Unavailable");
                },
                ok: async () => ({ messageId: "m2" }),
            }),
        );
        await drainOutbox(h.client, deliver);
        expect(valid.status).toBe("sent");
        expect(flaky).toMatchObject({ status: "pending", attempts: 1, claimedAt: null, lastError: "503 Service Unavailable" });
        expect(flaky.nextAttemptAt.getTime()).toBe(Date.now() + 30_000);

        // Antes do horário marcado o aviso não é tentado de novo.
        await drainOutbox(h.client, deliver);
        expect(flaky.attempts).toBe(1);

        for (let attempt = 2; attempt <= OUTBOX_MAX_ATTEMPTS; attempt++) {
            jest.setSystemTime(flaky.nextAttemptAt);
            await drainOutbox(h.client, deliver);
            expect(flaky.attempts).toBe(attempt);
        }
        expect(flaky.status).toBe("failed");
        jest.setSystemTime(Date.now() + 24 * 3_600_000);
        await drainOutbox(h.client, deliver);
        expect(flaky.attempts).toBe(OUTBOX_MAX_ATTEMPTS);
    });

    it("erro definitivo do próprio aviso não descarta os outros do mesmo canal", async () => {
        const h = harness();
        const bad = h.add("c1");
        const good = h.add("c1");
        const deliver: OutboxDeliver = async (_c, item) => {
            if (item.uuid === bad.uuid) throw new PermanentDeliveryError("Dados do aviso de contratação inválidos.");
            return { messageId: "m3" };
        };
        await drainOutbox(h.client, deliver);
        expect(bad).toMatchObject({ status: "failed", attempts: 1 });
        expect(good.status).toBe("sent");
    });

    it("entrega que não responde é cortada pelo limite de tempo e volta com espera", async () => {
        const h = harness();
        const stuck = h.add("lento");
        const valid = h.add("ok");
        const deliver = deliverBy({ lento: () => new Promise(() => undefined), ok: async () => ({ messageId: "m4" }) });
        await drainOutbox(h.client, deliver, 20);
        expect(stuck).toMatchObject({ status: "pending", attempts: 1 });
        expect(stuck.lastError).toContain("excedeu");
        expect(stuck.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
        expect(valid.status).toBe("sent");
    });

    it("recupera processamento abandonado e descarta o que já esgotou as tentativas", async () => {
        const h = harness();
        const old = new Date(Date.now() - OUTBOX_STALE_MS - 1_000);
        const recovered = h.add("ok", { status: "processing", claimedAt: old, attempts: 2 });
        const poison = h.add("ok", { status: "processing", claimedAt: old, attempts: OUTBOX_MAX_ATTEMPTS });
        const running = h.add("ok", { status: "processing", claimedAt: new Date(), attempts: 1 });
        await drainOutbox(h.client, async () => ({ messageId: "m5" }));
        expect(recovered).toMatchObject({ status: "sent", attempts: 3 });
        expect(poison.status).toBe("failed");
        expect(running.status).toBe("processing");
    });

    it("falha do banco em um aviso não interrompe os seguintes", async () => {
        const h = harness();
        const first = h.add("ok");
        const second = h.add("ok");
        const outbox = h.client.prisma.dreemycompetitions_outbox as unknown as {
            update: (args: { where: { uuid: string } }) => Promise<unknown>;
        };
        const original = outbox.update;
        outbox.update = async (args) => {
            if (args.where.uuid === first.uuid) throw new Error("conexão perdida");
            return original(args);
        };
        await expect(drainOutbox(h.client, async () => ({ messageId: "m6" }))).resolves.toBeUndefined();
        expect(first.status).toBe("processing");
        expect(second.status).toBe("sent");
    });
});
