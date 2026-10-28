import type DreemyClient from "../src/client";
import type { StreetMatchRow } from "../src/rp/streetMatch";
import { createStreetMatch, mutateStreetMatch } from "../src/rp/streetMatch";
import { blockingParticipation, MatchParticipationError, reservesPlayer } from "../src/rp/participation";
import { streetKickoffState } from "../src/rp/types";
import { newNarration } from "../src/rp/narration";
import { withStreetBots } from "../src/rp/streetRoster";

function game(uuid = "old") {
    const state = withStreetBots(streetKickoffState(uuid, "player", "rival", ["player"], ["rival"], 0), []);
    state.narration = newNarration(state.homePlayers, state.awayPlayers);
    return {
        uuid,
        state,
        status: "live",
        homePlayers: ["player"],
        awayPlayers: ["rival"],
        updatedAt: new Date(),
        createdAt: new Date(),
        challengedId: "rival",
    } as unknown as StreetMatchRow;
}
function setup(rows: StreetMatchRow[]) {
    const tx = {
        $queryRaw: jest.fn(async () => [{ locked: 1 }]),
        dreemyrp_street_matches: {
            findMany: jest.fn(async () => rows),
            create: jest.fn(async ({ data }) => data),
            findUnique: jest.fn(async () => rows[0]),
            updateMany: jest.fn(async () => ({ count: 1 })),
        },
        dreemyrp_members: { findMany: jest.fn(async () => [] as { clubId: string; discordId: string }[]) },
        dreemyrp_fixtures: { findFirst: jest.fn(async () => null as { clubId: string } | null) },
    };
    const transaction = jest.fn(async (run) => run(tx));
    const client = { prisma: { ...tx, $transaction: transaction } } as unknown as DreemyClient;
    return { tx, transaction, client };
}
const fresh = {
    uuid: "new",
    challengerId: "player",
    challengedId: null,
    homeCaptain: "player",
    homePlayers: ["player"],
    npcConst: 0,
    channelId: "new-channel",
};
it("inatividade de mais de 24h não libera jogador de uma partida ainda ativa", async () => {
    const old = game();
    old.updatedAt = new Date(Date.now() - 48 * 3600000);
    old.createdAt = old.updatedAt;
    const h = setup([old]);
    expect(reservesPlayer(old, "player")).toBe(true);
    await expect(createStreetMatch(h.client, fresh)).rejects.toBeInstanceOf(MatchParticipationError);
    expect(h.tx.dreemyrp_street_matches.create).not.toHaveBeenCalled();
});
it("criação valida novamente dentro da transação Serializable antes de gravar", async () => {
    const h = setup([]);
    await createStreetMatch(h.client, fresh);
    expect(h.transaction).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
    expect(h.tx.dreemyrp_street_matches.findMany).toHaveBeenCalled();
    expect(h.tx.dreemyrp_street_matches.create).toHaveBeenCalledTimes(1);
});
it("desafiado ocupado também impede reservar outro desafio", async () => {
    const h = setup([game()]);
    await expect(
        createStreetMatch(h.client, { ...fresh, challengerId: "free", homePlayers: ["free"], challengedId: "player" }),
    ).rejects.toBeInstanceOf(MatchParticipationError);
    expect(h.tx.dreemyrp_street_matches.create).not.toHaveBeenCalled();
});
it("convite pendente não vence uma reserva concorrente e o lobby não inicia com jogador ocupado", async () => {
    const existing = game("old"),
        lobby = { ...game("lobby"), status: "lobby", homePlayers: ["free"], awayPlayers: [] };
    const h = setup([lobby, existing]);
    await expect(mutateStreetMatch(h.client, "lobby", "lobby", () => ({ homePlayers: ["free", "player"] }))).rejects.toBeInstanceOf(
        MatchParticipationError,
    );
    await expect(
        mutateStreetMatch(h.client, "lobby", "lobby", () => ({ status: "live", homePlayers: ["free", "player"] })),
    ).rejects.toBeInstanceOf(MatchParticipationError);
    expect(h.tx.dreemyrp_street_matches.updateMany).not.toHaveBeenCalled();
});
it("um narrador ativo não pode iniciar outra partida, e atribuição nova respeita a regra", async () => {
    const old = game();
    old.state = {
        ...(old.state as object),
        narration: { ...newNarration(["player"], ["rival"]), assignments: { "npc:home:0": "narrator" } },
    } as never;
    const lobby = { ...game("lobby"), status: "lobby", homePlayers: ["free"], awayPlayers: [] };
    const h = setup([old]);
    await expect(createStreetMatch(h.client, { ...fresh, challengerId: "narrator", homePlayers: ["narrator"] })).rejects.toBeInstanceOf(
        MatchParticipationError,
    );
    h.tx.dreemyrp_street_matches.findUnique.mockResolvedValue(lobby);
    h.tx.dreemyrp_street_matches.findMany.mockResolvedValue([lobby, old]);
    await expect(
        mutateStreetMatch(h.client, "lobby", "lobby", () => ({ state: { narration: { assignments: { "npc:home:0": "player" } } } })),
    ).rejects.toBeInstanceOf(MatchParticipationError);
});
it("permite a mesma pessoa jogar e narrar NPCs dentro da mesma partida", async () => {
    const row = game("same");
    const h = setup([row]);
    expect(await blockingParticipation(h.client.prisma, ["player"], "same")).toBeNull();
    await expect(
        mutateStreetMatch(h.client, "same", "live", () => ({ state: { narration: { assignments: { "npc:home:0": "player" } } } })),
    ).resolves.toMatchObject({ ok: true });
});
it("libera partidas encerradas ou canceladas e lobbies expirados", async () => {
    for (const status of ["done", "cancelled"]) {
        const row = { ...game(), status };
        expect(reservesPlayer(row, "player")).toBe(false);
    }
    const ended = game();
    (ended.state as unknown as { phase: string }).phase = "ended";
    expect(reservesPlayer(ended, "player")).toBe(false);
    const lobby = { ...game(), status: "lobby", createdAt: new Date(Date.now() - 11 * 60000) };
    expect(reservesPlayer(lobby, "player")).toBe(false);
    expect(await blockingParticipation(setup([ended, lobby]).client.prisma, ["player"])).toBeNull();
});
it("não bloqueia cancelamento por causa de outra partida, permitindo limpar duplicatas antigas", async () => {
    const lobby = { ...game("lobby"), status: "lobby" };
    const h = setup([lobby, game()]);
    await expect(mutateStreetMatch(h.client, "lobby", "lobby", () => ({ status: "cancelled" }))).resolves.toMatchObject({ ok: true });
});
it("jogo oficial legado também reserva o jogador", async () => {
    const h = setup([]);
    h.tx.dreemyrp_members.findMany.mockResolvedValue([{ clubId: "club", discordId: "player" }]);
    h.tx.dreemyrp_fixtures.findFirst.mockResolvedValue({ clubId: "club" });
    expect(await blockingParticipation(h.client.prisma, ["player"])).toBe("player");
});

it("revalida a ocupação após conflito Serializable, impedindo a segunda gravação", async () => {
    const { Prisma } = jest.requireActual("@prisma/client") as typeof import("@prisma/client");
    const h = setup([]);
    h.transaction.mockImplementationOnce(async (run) => {
        await run(h.tx); // This tentative write is rolled back by the simulated database conflict.
        h.tx.dreemyrp_street_matches.findMany.mockResolvedValue([game("concurrent-winner")]);
        throw new Prisma.PrismaClientKnownRequestError("serialization conflict", { code: "P2034", clientVersion: "6.12.0" });
    });
    await expect(createStreetMatch(h.client, fresh)).rejects.toBeInstanceOf(MatchParticipationError);
    expect(h.transaction).toHaveBeenCalledTimes(2);
    expect(h.tx.dreemyrp_street_matches.create).toHaveBeenCalledTimes(1);
});
