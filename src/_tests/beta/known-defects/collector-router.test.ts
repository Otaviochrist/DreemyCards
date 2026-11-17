/**
 * DEFEITO CONHECIDO (auditoria completa de 2026-11-13). Este teste afirma o defeito que ainda existe,
 * não o comportamento desejado: quem corrigir o defeito deve inverter a asserção junto com a correção.
 */
import { collectButtons, type CollectorHandle } from "../../../controllers/collectorController";
import { isUserBlacklisted } from "../../../security/authorization";
import { button, fixtureClient, flush, gate, userId } from "../fixtures";

jest.mock("../../../security/authorization", () => ({ isUserBlacklisted: jest.fn(async () => false) }));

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

test("R02 [defeito conhecido]: handler já iniciado executa mesmo depois de o collector terminar", async () => {
    const lookup = gate();
    jest.mocked(isUserBlacklisted).mockImplementation(async () => {
        await lookup.promise;
        return false;
    });
    let ended = false,
        ranAfterEnd = false;
    handle = collectButtons({
        client: env.client,
        message: button(env.client).message,
        allowedUserIds: [userId],
        multiple: true,
        onCollect: async () => {
            ranAfterEnd = ended;
        },
        onEnd: () => {
            ended = true;
        },
    });
    env.client.emit("interactionCreate", button(env.client));
    await flush();
    handle.stop("time");
    await flush();
    expect(ended).toBe(true);
    lookup.release();
    await flush();
    expect(ranAfterEnd).toBe(true);
});
