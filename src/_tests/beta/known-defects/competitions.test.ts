/**
 * DEFEITOS CONHECIDOS (auditoria completa de 2026-11-13). Estes testes afirmam defeitos que ainda existem,
 * não o comportamento desejado: quem corrigir um deles deve inverter a asserção junto com a correção.
 */
import { startCompetitions } from "../../../competitions/runtime";
import { advanceCompetition, recoverCompetitionDefense } from "../../../competitions/live";
import { drainOutbox } from "../../../competitions/outbox";
import { fixtureClient } from "../fixtures";
import { edition, fixture, match } from "../competition-fixtures";

jest.mock("../../../competitions/live", () => ({ advanceCompetition: jest.fn(), recoverCompetitionDefense: jest.fn() }));
jest.mock("../../../competitions/outbox", () => ({ drainOutbox: jest.fn() }));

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

test("R05 [defeito conhecido]: worker visita os mesmos 100 jogos e deixa o 101 sem visita", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => fixture(`f-${i}`));
    const visible = rows.slice(0, 100);
    const find = jest.spyOn(env.prisma.dreemycompetitions_fixtures, "findMany");
    const lookup = jest.spyOn(env.prisma.dreemyrp_street_matches, "findUnique");
    for (let cycle = 0; cycle < 2; cycle++) {
        find.mockResolvedValueOnce(visible).mockResolvedValueOnce([]);
        for (const row of visible) lookup.mockResolvedValueOnce(match(row.uuid));
    }
    startCompetitions(env.client);
    await jest.advanceTimersByTimeAsync(15_001);
    const visited = new Set(jest.mocked(advanceCompetition).mock.calls.map((call) => call[1]));
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ take: 100 }));
    expect(advanceCompetition).toHaveBeenCalledTimes(200);
    expect(visited.size).toBe(100);
    expect(visited.has("f-100")).toBe(false);
});

test("R14 [defeito conhecido]: lobby muda de status mas o aviso se perde quando a outbox falha", async () => {
    jest.spyOn(env.prisma.dreemycompetitions_fixtures, "findMany")
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([fixture("f", "lobby")])
        .mockResolvedValue([]);
    const update = jest.spyOn(env.prisma.dreemycompetitions_fixtures, "updateMany").mockResolvedValue({ count: 1 });
    jest.spyOn(env.prisma.dreemycompetitions_editions, "findUniqueOrThrow").mockResolvedValue(edition());
    const enqueue = jest
        .spyOn(env.prisma.dreemycompetitions_outbox, "upsert")
        .mockRejectedValueOnce(new Error("banco temporariamente indisponível"));
    startCompetitions(env.client);
    await jest.advanceTimersByTimeAsync(15_001);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "scheduled" }) }));
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(drainOutbox).toHaveBeenCalled();
});
