import { Prisma, type dreemycards_users } from "@prisma/client";
import PositionCommand from "../../commands/utils/positionCommand";
import { lineupHasPlayer, normalizeLineup } from "../../controllers/formationController";
import type { Player } from "../../types/player";
import { conflict, fixtureClient, gate, positionInteraction, userId } from "./fixtures";

const striker: Player = {
    id: "vendida",
    nome: "Atacante",
    pos: "ca",
    overall: 99,
    habilidade: 99,
    raridade: "ouro",
    pais: "BR",
    foto_card: "",
};
const keeper: Player = { ...striker, id: "goleiro", nome: "Goleiro", pos: "gk" };
function row(): dreemycards_users {
    return {
        uuid: "u",
        id: userId,
        timeName: "Teste",
        timeSigla: "TST",
        elenco: [striker.id, keeper.id],
        money: 0n,
        vantages: {},
        functionalities: {},
        blacklist: false,
        obterCooldown: 0n,
        dailyCommonCooldown: 0n,
        dailyAssinanteCooldown: 0n,
        dailyBoosterCooldown: 0n,
        jogadores: {
            gol: "000000",
            ca: { ...striker },
            zag: ["000000", "000000", "000000", "000000"],
            mc: ["000000", "000000", "000000"],
            p: ["000000", "000000"],
        },
    };
}

function prismaResult<T>(run: () => Promise<T>): Prisma.PrismaPromise<T> {
    const promise = run();
    return {
        [Symbol.toStringTag]: "PrismaPromise",
        then: promise.then.bind(promise),
        catch: promise.catch.bind(promise),
        finally: promise.finally.bind(promise),
    };
}

let env: ReturnType<typeof fixtureClient>;
beforeEach(() => {
    env = fixtureClient();
    for (const card of [striker, keeper]) {
        env.client.catalog.all.push(card);
        env.client.catalog.byId.set(card.id, card);
    }
});
afterEach(async () => {
    await env.client.destroy();
    await env.prisma.$disconnect();
    jest.restoreAllMocks();
});

function repository(pauseFirstRead = false) {
    let current = row(),
        saved: unknown = current.jogadores;
    let inside = false,
        version = 0,
        readVersion = 0,
        first = true;
    const entered = gate(),
        resume = gate();
    const reads: boolean[] = [],
        writes: boolean[] = [];
    const tx = jest.spyOn(env.prisma, "$transaction").mockImplementation(async (run) => {
        inside = true;
        try {
            return await run(env.prisma);
        } finally {
            inside = false;
        }
    });
    jest.spyOn(env.prisma.dreemycards_users, "findUnique").mockImplementation(() =>
        prismaResult(async () => {
            reads.push(inside);
            readVersion = version;
            const snapshot = structuredClone(current);
            if (first && pauseFirstRead) {
                first = false;
                entered.release();
                await resume.promise;
            }
            return snapshot;
        }),
    );
    const update = jest.spyOn(env.prisma.dreemycards_users, "update").mockImplementation(({ data }) =>
        prismaResult(async () => {
            writes.push(inside);
            if (inside && version !== readVersion) throw conflict();
            saved = data.jogadores;
            return current;
        }),
    );
    return {
        tx,
        update,
        reads,
        writes,
        entered,
        resume,
        lineup: () => normalizeLineup(saved),
        sellStriker: () => {
            const previous = current.jogadores;
            if (!previous || typeof previous !== "object" || Array.isArray(previous)) throw new Error("Fixture de escalação inválida.");
            current = { ...current, elenco: [keeper.id], jogadores: { ...previous, ca: "000000" } };
            version++;
        },
        removeKeeper: () => {
            current.elenco = [striker.id];
        },
    };
}

test.each(["auto", "set", "reset"] as const)("R12/A01: /position %s não restaura carta vendida após a leitura", async (mode) => {
    const db = repository(true);
    const pending = new PositionCommand().handleExecution(env.client, positionInteraction(env.client, mode));
    await db.entered.promise;
    db.sellStriker();
    db.resume.release();
    await pending;
    expect(lineupHasPlayer(db.lineup(), striker.id)).toBe(false);
    expect(lineupHasPlayer(db.lineup(), keeper.id)).toBe(mode !== "reset");
    expect(db.reads.every(Boolean)).toBe(true);
    expect(db.writes.every(Boolean)).toBe(true);
    expect(db.tx).toHaveBeenCalledTimes(2);
});

test("A01: autoescalação normal valida e grava na mesma transação serializável", async () => {
    const db = repository();
    await new PositionCommand().handleExecution(env.client, positionInteraction(env.client, "auto"));
    expect(lineupHasPlayer(db.lineup(), striker.id)).toBe(true);
    expect(lineupHasPlayer(db.lineup(), keeper.id)).toBe(true);
    expect(db.reads).toEqual([true]);
    expect(db.writes).toEqual([true]);
    expect(db.tx).toHaveBeenCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
});

test("A01: seleção manual recusa carta que não pertence ao usuário", async () => {
    const db = repository();
    db.removeKeeper();
    await new PositionCommand().handleExecution(env.client, positionInteraction(env.client, "set"));
    expect(db.update).not.toHaveBeenCalled();
});

test("A01: seleção manual recusa posição incompatível sem gravar", async () => {
    const db = repository();
    await new PositionCommand().handleExecution(env.client, positionInteraction(env.client, "set", striker.id));
    expect(db.update).not.toHaveBeenCalled();
});

test("A01: erro de persistência não deixa alteração parcial", async () => {
    const db = repository();
    const before = db.lineup();
    db.update.mockRejectedValueOnce(new Error("falha de escrita simulada"));
    await expect(new PositionCommand().handleExecution(env.client, positionInteraction(env.client, "auto"))).rejects.toThrow(
        "falha de escrita simulada",
    );
    expect(db.lineup()).toEqual(before);
});
