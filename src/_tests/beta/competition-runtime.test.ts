import { startCompetitions } from "../../competitions/runtime";
import { advanceCompetition, recoverCompetitionDefense } from "../../competitions/live";
import { drainOutbox } from "../../competitions/outbox";
import { fixtureClient, gate } from "./fixtures";
import { edition, fixture, match, notice } from "./competition-fixtures";

jest.mock("../../competitions/live", () => ({ advanceCompetition: jest.fn(), recoverCompetitionDefense: jest.fn() }));
jest.mock("../../competitions/outbox", () => ({ drainOutbox: jest.fn() }));

let env: ReturnType<typeof fixtureClient>;
beforeEach(() => {
    env = fixtureClient();
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.mocked(advanceCompetition).mockReset().mockResolvedValue(undefined);
    jest.mocked(recoverCompetitionDefense).mockReset().mockResolvedValue(undefined);
    jest.mocked(drainOutbox).mockReset().mockResolvedValue(undefined);
});
afterEach(async () => {
    jest.clearAllTimers();
    jest.useRealTimers();
    await env.client.destroy();
    await env.prisma.$disconnect();
    jest.restoreAllMocks();
});

function lives() {
    jest.spyOn(env.prisma.dreemycompetitions_fixtures, "findMany")
        .mockResolvedValueOnce([fixture("a"), fixture("b")])
        .mockResolvedValue([]);
    return jest.spyOn(env.prisma.dreemyrp_street_matches, "findUnique").mockResolvedValueOnce(match("a")).mockResolvedValueOnce(match("b"));
}
function lobbies() {
    jest.spyOn(env.prisma.dreemycompetitions_fixtures, "findMany")
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([fixture("a", "lobby"), fixture("b", "lobby")])
        .mockResolvedValue([]);
    const update = jest.spyOn(env.prisma.dreemycompetitions_fixtures, "updateMany").mockResolvedValue({ count: 1 });
    jest.spyOn(env.prisma.dreemycompetitions_editions, "findUniqueOrThrow").mockResolvedValue(edition());
    const enqueue = jest.spyOn(env.prisma.dreemycompetitions_outbox, "upsert").mockResolvedValue(notice());
    return { update, enqueue };
}

test.each(["read", "recover", "advance"] as const)(
    "R04/A06: erro em %s da primeira partida não interrompe a segunda nem a outbox",
    async (stage) => {
        const lookup = lives();
        const error = new Error(`falha simulada: ${stage}`);
        if (stage === "read") lookup.mockReset().mockRejectedValueOnce(error).mockResolvedValueOnce(match("b"));
        if (stage === "recover") jest.mocked(recoverCompetitionDefense).mockRejectedValueOnce(error);
        if (stage === "advance") jest.mocked(advanceCompetition).mockRejectedValueOnce(error);
        startCompetitions(env.client);
        await jest.advanceTimersByTimeAsync(1);
        expect(advanceCompetition).toHaveBeenCalledWith(env.client, "b");
        expect(drainOutbox).toHaveBeenCalledTimes(1);
        expect(console.error).toHaveBeenCalled();
    },
);

test.each(["update", "enqueue"] as const)("A06: falha em %s de um lobby permite processar o próximo e drenar avisos", async (stage) => {
    const { update, enqueue } = lobbies();
    const error = new Error(`lobby inválido: ${stage}`);
    if (stage === "update") update.mockRejectedValueOnce(error);
    else enqueue.mockRejectedValueOnce(error);
    startCompetitions(env.client);
    await jest.advanceTimersByTimeAsync(1);
    expect(update).toHaveBeenCalledTimes(2);
    expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ where: { sourceKey: "lobby.expired:b:1970-01-01T00:00:00.000Z" } }));
    expect(drainOutbox).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalled();
});

test("A06: partida ausente é ignorada; partida válida e lobby expiram normalmente", async () => {
    const { update, enqueue } = lobbies();
    jest.mocked(env.prisma.dreemycompetitions_fixtures.findMany)
        .mockReset()
        .mockResolvedValueOnce([fixture("ausente"), fixture("valida")])
        .mockResolvedValueOnce([fixture("b", "lobby")])
        .mockResolvedValue([]);
    jest.spyOn(env.prisma.dreemyrp_street_matches, "findUnique").mockResolvedValueOnce(null).mockResolvedValueOnce(match("valida"));
    startCompetitions(env.client);
    await jest.advanceTimersByTimeAsync(1);
    expect(advanceCompetition).toHaveBeenCalledTimes(1);
    expect(advanceCompetition).toHaveBeenCalledWith(env.client, "valida");
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "scheduled", readyDeadline: null, lineup: {} } }));
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(drainOutbox).toHaveBeenCalledTimes(1);
});

test("A06: ciclos não se sobrepõem e a trava é liberada após uma falha", async () => {
    lives();
    const held = gate();
    jest.mocked(recoverCompetitionDefense).mockImplementationOnce(async () => {
        await held.promise;
        throw new Error("falha ao recuperar");
    });
    startCompetitions(env.client);
    await jest.advanceTimersByTimeAsync(15_001);
    const callsWhileHeld = jest.mocked(env.prisma.dreemycompetitions_fixtures.findMany).mock.calls.length;
    held.release();
    await jest.advanceTimersByTimeAsync(1);
    await jest.advanceTimersByTimeAsync(15_000);
    expect(callsWhileHeld).toBe(1);
    expect(drainOutbox).toHaveBeenCalledTimes(2);
});
