import { collectButtons, type CollectorHandle } from "../../controllers/collectorController";
import { isUserBlacklisted } from "../../security/authorization";
import { button, fixtureClient, flush, gate, userId } from "./fixtures";

jest.mock("../../security/authorization", () => ({ isUserBlacklisted: jest.fn(async () => false) }));

let env: ReturnType<typeof fixtureClient>;
let handle: CollectorHandle | undefined;
beforeEach(() => {
    env = fixtureClient();
    jest.mocked(isUserBlacklisted).mockResolvedValue(false);
});
afterEach(async () => {
    handle?.stop("test-end");
    handle = undefined;
    await env.client.destroy();
    await env.prisma.$disconnect();
    jest.restoreAllMocks();
    jest.clearAllMocks();
});

function collect(onCollect: () => Promise<void>) {
    handle = collectButtons({
        client: env.client,
        message: button(env.client).message,
        allowedUserIds: [userId],
        multiple: true,
        onCollect,
    });
}

async function click(actorId = userId) {
    env.client.emit("interactionCreate", button(env.client, actorId));
    await flush();
}

test("R01/A02: cliques rejeitados não liberam o lock adquirido por outra execução", async () => {
    const held = gate();
    let active = 0,
        peak = 0,
        starts = 0;
    collect(async () => {
        starts++;
        active++;
        peak = Math.max(peak, active);
        try {
            await held.promise;
        } finally {
            active--;
        }
    });
    try {
        await click();
        await click();
        await click();
        expect({ starts, peak }).toEqual({ starts: 1, peak: 1 });
    } finally {
        held.release();
        await flush();
    }
    await click();
    expect(starts).toBe(2);
});

test("A02: erro do dono da trava permite a próxima tentativa", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const onCollect = jest.fn<Promise<void>, []>().mockRejectedValueOnce(new Error("falha simulada")).mockResolvedValue(undefined);
    collect(onCollect);
    await click();
    await click();
    expect(onCollect).toHaveBeenCalledTimes(2);
});

test("A02: usuário não autorizado não executa nem libera a trava", async () => {
    const held = gate();
    const onCollect = jest.fn(async () => {
        await held.promise;
    });
    collect(onCollect);
    try {
        await click();
        await click("777777777777777777");
        await click();
        expect(onCollect).toHaveBeenCalledTimes(1);
    } finally {
        held.release();
        await flush();
    }
});

test("A02: usuário bloqueado não executa o callback", async () => {
    jest.mocked(isUserBlacklisted).mockResolvedValue(true);
    const onCollect = jest.fn(async () => undefined);
    collect(onCollect);
    await click();
    expect(onCollect).not.toHaveBeenCalled();
});
