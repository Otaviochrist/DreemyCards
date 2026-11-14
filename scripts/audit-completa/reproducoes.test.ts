/** Auditoria: estas asserções confirmam DEFEITOS existentes, não comportamento desejado. Sem serviços reais. */
import { EventEmitter } from "node:events";
import { collectButtons } from "../../src/controllers/collectorController";
import { isUserBlacklisted } from "../../src/security/authorization";
import InteractionCreateEvent from "../../src/events/interactionCreate";
import { handleOverview } from "../../src/rp/overviewUi";
import { startCompetitions } from "../../src/competitions/runtime";
import { recoverCompetitionDefense, advanceCompetition } from "../../src/competitions/live";
import { drainOutbox } from "../../src/competitions/outbox";
import { checkRateLimit, resetRateLimit } from "../../src/security/rateLimit.redis";
import { resetCooldown } from "../../src/security/rateLimit";
import { applyDribble } from "../../src/rp/engine";
import { emptyDice, streetKickoffState, type SheetView } from "../../src/rp/types";
import { MINIMA } from "../../src/config/rp";
import { readMatchState } from "../../src/rp/stateJson";
import { tickOffensive } from "../../src/rp/matchState";
import { configOf } from "../../src/competitions/config";
import { financialTransaction } from "../../src/economy/wallet";
import { actionRandom, withActionRoll } from "../../src/rp/rollRandom";
import { Prisma } from "@prisma/client";
import PositionCommand from "../../src/commands/utils/positionCommand";
import { sellPlayer } from "../../src/controllers/economyManager";
import { autoLineup, lineupHasPlayer, totalSkill } from "../../src/controllers/formationController";
import { emptyCatalog, type Player } from "../../src/types/player";
import { buildCatalog, generatePlayers, ownedPlayers } from "../../src/controllers/playersManager";

jest.mock("../../src/security/authorization", () => ({ isUserBlacklisted: jest.fn(async () => false) }));
jest.mock("../../src/rp/overviewUi", () => ({ OVERVIEW_PREFIX: "rp:overview:", handleOverview: jest.fn() }));
jest.mock("../../src/competitions/live", () => ({ recoverCompetitionDefense: jest.fn(), advanceCompetition: jest.fn() }));
jest.mock("../../src/competitions/outbox", () => ({ drainOutbox: jest.fn() }));

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
function gate() {
    let release!: () => void;
    const promise = new Promise<void>((resolve) => {
        release = resolve;
    });
    return { promise, release };
}
function interaction() {
    return { customId: "x", user: { id: "u1" }, deferUpdate: jest.fn(async () => undefined), reply: jest.fn(), followUp: jest.fn() };
}
function collector(onCollect: () => Promise<void>) {
    const emitter = new EventEmitter();
    const message = { id: "m", channelId: "c", createMessageComponentCollector: () => emitter };
    collectButtons({ client: {} as never, message: message as never, allowedUserIds: ["u1"], multiple: true, onCollect });
    return emitter;
}
beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(isUserBlacklisted).mockResolvedValue(false);
});
afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
});

test("R01: terceiro clique entra enquanto o primeiro ainda executa", async () => {
    const held = gate();
    let active = 0,
        peak = 0,
        starts = 0;
    const emitter = collector(async () => {
        starts++;
        active++;
        peak = Math.max(peak, active);
        await held.promise;
        active--;
    });
    emitter.emit("collect", interaction());
    await flush();
    emitter.emit("collect", interaction());
    await flush();
    emitter.emit("collect", interaction());
    await flush();
    expect({ starts, peak }).toEqual({ starts: 2, peak: 2 });
    held.release();
    await flush();
});

test("R02: handler já iniciado executa mesmo depois de o collector terminar", async () => {
    const lookup = gate();
    jest.mocked(isUserBlacklisted).mockImplementation(async () => {
        await lookup.promise;
        return false;
    });
    let ended = false,
        ranAfterEnd = false;
    const emitter = collector(async () => {
        ranAfterEnd = ended;
    });
    emitter.on("end", () => {
        ended = true;
    });
    emitter.emit("collect", interaction());
    emitter.emit("end", new Map(), "time");
    lookup.release();
    await flush();
    expect(ranAfterEnd).toBe(true);
});

test("R03: router retém confirmação do overview por mais de 3 segundos", async () => {
    jest.useFakeTimers();
    jest.mocked(isUserBlacklisted).mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(false), 3100)));
    const button = {
        ...interaction(),
        customId: "rp:overview:street:m:summary:0",
        isAutocomplete: () => false,
        isChatInputCommand: () => false,
        isMessageComponent: () => true,
        isModalSubmit: () => false,
        isButton: () => true,
    };
    jest.mocked(handleOverview).mockImplementation(async (_client, i) => {
        await i.deferUpdate();
    });
    const pending = new InteractionCreateEvent({} as never).execute(button as never);
    await jest.advanceTimersByTimeAsync(3001);
    expect(button.deferUpdate).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(99);
    await pending;
    expect(button.deferUpdate).toHaveBeenCalledTimes(1);
});

test("R04: erro na primeira partida impede segunda partida e outbox", async () => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.mocked(recoverCompetitionDefense).mockRejectedValueOnce(new Error("partida inconsistente"));
    const db = {
        dreemycompetitions_fixtures: { findMany: jest.fn(async () => [{ uuid: "a" }, { uuid: "b" }]) },
        dreemyrp_street_matches: { findUnique: jest.fn(async () => ({ uuid: "street-a" })) },
    };
    startCompetitions({ prisma: db } as never);
    await jest.advanceTimersByTimeAsync(1);
    expect(recoverCompetitionDefense).toHaveBeenCalledTimes(1);
    expect(advanceCompetition).not.toHaveBeenCalled();
    expect(drainOutbox).not.toHaveBeenCalled();
});

test("R05: worker visita os mesmos 100 jogos e deixa o 101 sem visita", async () => {
    jest.useFakeTimers();
    jest.mocked(recoverCompetitionDefense).mockResolvedValue(undefined);
    jest.mocked(advanceCompetition).mockResolvedValue(undefined);
    const rows = Array.from({ length: 101 }, (_, i) => ({ uuid: `f-${i}` }));
    const db = {
        dreemycompetitions_fixtures: { findMany: jest.fn(async ({ where, take }) => (where.status === "live" ? rows.slice(0, take) : [])) },
        dreemyrp_street_matches: { findUnique: jest.fn(async ({ where }) => ({ uuid: where.competitionFixtureId })) },
    };
    startCompetitions({ prisma: db } as never);
    await jest.advanceTimersByTimeAsync(15001);
    const visited = new Set(jest.mocked(advanceCompetition).mock.calls.map((call) => call[1]));
    expect(advanceCompetition).toHaveBeenCalledTimes(200);
    expect(visited.size).toBe(100);
    expect(visited.has("f-100")).toBe(false);
});

test("R06: resetCooldown usado pelos comandos não libera o limitador do router", async () => {
    const config = { action: "match", userId: "audit-reset", limit: 1, windowMs: 15000 };
    await resetRateLimit(config.action, config.userId);
    expect((await checkRateLimit(config)).allowed).toBe(true);
    resetCooldown(config.action, config.userId);
    expect((await checkRateLimit(config)).allowed).toBe(false);
    await resetRateLimit(config.action, config.userId);
});

test("R07: drible vence com 3 no desempate apesar de mínima 8", () => {
    const sheet = (id: string, position: SheetView["position"]): SheetView => ({
        id,
        discordId: id,
        position,
        dice: emptyDice(12),
        fintas: 3,
        skillId: null,
        trained: [],
    });
    const state = { ...streetKickoffState("m", "h", "a", ["h"], ["a"], 0), deadBall: null, phase: "await_dribble" as const };
    const samples = [9.1 / 12, 9.1 / 12, 2.1 / 12, 1.1 / 12];
    const result = applyDribble(state, sheet("h", "mc"), "avancar", () => samples.shift() ?? 0.9, sheet("a", "zag"));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.state.phase).toBe("open");
    expect(result.state.possession).toBe("human");
    expect(result.text).toContain("3 vs 2");
    expect(MINIMA.avancar).toBe(8);
});

test("R08: timeout da outbox não cancela envio que completa depois", async () => {
    const real = jest.requireActual<typeof import("../../src/competitions/outbox")>("../../src/competitions/outbox");
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    let delivered = false;
    const updates: unknown[] = [];
    const db = {
        dreemycompetitions_outbox: {
            updateMany: jest.fn(async () => ({ count: 1 })),
            findMany: jest.fn(async () => [{ uuid: "job", sourceKey: "source", channelId: "c", attempts: 0 }]),
            update: jest.fn(async (args) => {
                updates.push(args);
            }),
        },
    };
    const task = real.drainOutbox(
        { prisma: db } as never,
        async () => {
            await new Promise((r) => setTimeout(r, 100));
            delivered = true;
            return { messageId: "late" };
        },
        10,
    );
    await jest.advanceTimersByTimeAsync(11);
    await task;
    expect(delivered).toBe(false);
    expect(updates).toContainEqual(expect.objectContaining({ data: expect.objectContaining({ status: "pending" }) }));
    await jest.advanceTimersByTimeAsync(100);
    expect(delivered).toBe(true);
    expect(updates).not.toContainEqual(expect.objectContaining({ data: expect.objectContaining({ status: "sent" }) }));
});

test("R09: leitor aceita estado parcial e contador vira NaN", () => {
    const parsed = readMatchState({ sector: 999, humanGoals: -3, npcGoals: 0.5, half: 1, possession: "human", phase: "open" });
    expect(parsed).not.toBeNull();
    expect(Number.isNaN(tickOffensive(parsed!).offensiveThisHalf)).toBe(true);
});

test("R10: retry de transação consome outro sorteio dentro da mesma rolagem", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0.1);
    const rolls: number[] = [];
    let attempts = 0;
    const db = {
        $transaction: async (operation: (tx: unknown) => Promise<number>) => {
            const result = await operation({});
            if (++attempts === 1) throw new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "6" });
            return result;
        },
    };
    const result = await withActionRoll(0.9, 0, () =>
        financialTransaction(db as never, async () => {
            const roll = actionRandom();
            rolls.push(roll);
            return roll;
        }),
    );
    expect(rolls).toEqual([0.9, 0.1]);
    expect(result).toBe(0.1);
});

test("R11: configuração JSON inválida substitui defaults e quebra consumidor", () => {
    const config = configOf({ zones: null, prizes: "inválido" });
    expect(() => config.zones.find(() => true)).toThrow(TypeError);
});

test("R12: /position auto restaura carta vendida durante a leitura", async () => {
    const card: Player = {
        id: "carta",
        nome: "Carta",
        pos: "ca",
        overall: 99,
        habilidade: 99,
        raridade: "ouro",
        pais: "BR",
        foto_card: "",
    };
    const catalog = emptyCatalog();
    catalog.all = [card];
    catalog.byId.set(card.id, card);
    const state = { id: "u1", elenco: [card.id], jogadores: autoLineup([card]) };
    const hold = gate(),
        entered = gate();
    let first = true,
        balance = 10000n;
    const tx = {
        dreemycards_users: {
            findUnique: async () => {
                const snapshot = structuredClone(state);
                if (first) {
                    first = false;
                    entered.release();
                    await hold.promise;
                }
                return snapshot;
            },
            update: async ({ data }: { data: Partial<typeof state> }) => {
                Object.assign(state, data);
                return structuredClone(state);
            },
        },
        dreemyeconomy_wallets: {
            findUnique: async () => ({ discordId: "u1", balance }),
            update: async ({ data }: { data: { balance: { increment: bigint } } }) => {
                balance += data.balance.increment;
                return { balance };
            },
        },
        dreemyeconomy_ledger: { create: async () => ({}) },
    };
    const client = { catalog, prisma: { ...tx, $transaction: async (fn: (arg: typeof tx) => unknown) => fn(tx) } };
    const pending = new PositionCommand().handleExecution(
        client as never,
        {
            user: { id: "u1" },
            options: { getSubcommand: () => "auto" },
            reply: jest.fn(),
        } as never,
    );
    await entered.promise;
    expect(await sellPlayer(client as never, "u1", card.id, 2000)).toEqual({ ok: true });
    expect(lineupHasPlayer(state.jogadores, card.id)).toBe(false);
    hold.release();
    await pending;
    expect(state.elenco).toEqual([]);
    expect(balance).toBe(12000n);
    expect(lineupHasPlayer(state.jogadores, card.id)).toBe(true);
    expect(totalSkill(state.jogadores)).toBe(99);
});

test("R13: catálogo inconsistente entrega carta invisível à coleção", () => {
    const card: Player = {
        id: "orfa",
        nome: "Órfã",
        pos: "ca",
        overall: 70,
        habilidade: 70,
        raridade: "bronze",
        pais: "BR",
        foto_card: "",
    };
    const catalog = buildCatalog({
        all_players: [],
        bronze_players: [card],
        prata_players: [],
        ouro_players: [],
        especial_players: [],
        secreto_players: [],
    });
    expect(generatePlayers(catalog, [1, 0, 0, 0, 0], 1).map((c) => c.id)).toEqual(["orfa"]);
    expect(ownedPlayers(catalog, ["orfa"])).toEqual([]);
});

test("R14: lobby muda de status mas aviso se perde quando a outbox falha", async () => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    let status = "lobby";
    const fixture = { uuid: "f", editionId: "e", readyDeadline: new Date(0) };
    const db = {
        dreemycompetitions_fixtures: {
            findMany: jest.fn(async ({ where }) => (where.status === status ? [fixture] : [])),
            updateMany: jest.fn(async () => {
                status = "scheduled";
                return { count: 1 };
            }),
        },
        dreemycompetitions_editions: { findUniqueOrThrow: jest.fn(async () => ({ channelId: "c" })) },
        dreemycompetitions_outbox: { upsert: jest.fn().mockRejectedValueOnce(new Error("banco temporariamente indisponível")) },
    };
    startCompetitions({ prisma: db } as never);
    await jest.advanceTimersByTimeAsync(15001);
    expect(status).toBe("scheduled");
    expect(db.dreemycompetitions_outbox.upsert).toHaveBeenCalledTimes(1);
    expect(drainOutbox).toHaveBeenCalledTimes(1);
});
