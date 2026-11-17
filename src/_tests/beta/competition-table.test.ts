import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { dreemycompetitions_participants as Participant } from "@prisma/client";
import { competitionTable } from "../../ui/competitionTable";
import type { Standing } from "../../competitions/standings";
import type { Zone } from "../../competitions/config";

const canvasPrototype: Canvas = Object.getPrototypeOf(createCanvas(1, 1));
const PNG_SIGNATURE = "89504e470d0a1a0a";

function team(id: string, name: string): Participant {
    return {
        uuid: id,
        editionId: "e",
        teamKey: id,
        clubId: null,
        npcId: null,
        name,
        crestUrl: null,
        npcConst: 0,
        group: 0,
        seed: 1,
        entryStage: 0,
        originRightId: null,
    };
}
function row(id: string, position: number, pts: number): Standing {
    return { team: team(id, `Time ${id}`), position, pts, played: 3, won: 1, drawn: 0, lost: 2, gf: 3, ga: 4, gd: -1, unresolved: false };
}
const zones: Zone[] = [{ id: "z", name: "Título", color: "#e1ed18", from: 1, to: 1 }];
function options(title = "Brasileirão") {
    return { title, subtitle: "Temporada 1", round: "Rodada 3", rows: [row("a", 1, 9), row("b", 2, 6)], zones };
}

afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
});

test("devolve um PNG válido", async () => {
    const image = await competitionTable(options("png-valido"));
    expect(image.subarray(0, 8).toString("hex")).toBe(PNG_SIGNATURE);
});

test("codifica com encode png e nunca com toBuffer", async () => {
    const toBuffer = jest.spyOn(canvasPrototype, "toBuffer"),
        encode = jest.spyOn(canvasPrototype, "encode");
    await competitionTable(options("encode-assincrono"));
    expect(toBuffer).not.toHaveBeenCalled();
    expect(encode).toHaveBeenCalledTimes(1);
    expect(encode).toHaveBeenCalledWith("png");
});

test("mesmas opções em horários diferentes desenham uma vez só (o horário não entra na chave)", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick"] });
    jest.setSystemTime(new Date("2026-11-17T10:00:00Z"));
    const encode = jest.spyOn(canvasPrototype, "encode");
    const first = await competitionTable(options("mesma-chave"));
    jest.setSystemTime(new Date("2026-11-17T10:05:00Z"));
    const second = await competitionTable(options("mesma-chave"));
    expect(encode).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
});

test("opções diferentes desenham de novo", async () => {
    const encode = jest.spyOn(canvasPrototype, "encode");
    await competitionTable(options("chave-a"));
    await competitionTable(options("chave-b"));
    expect(encode).toHaveBeenCalledTimes(2);
});

test("falha no encode rejeita e a chamada seguinte tenta de novo", async () => {
    const encode = jest.spyOn(canvasPrototype, "encode").mockRejectedValueOnce(new Error("falha ao codificar"));
    await expect(competitionTable(options("falha-encode"))).rejects.toThrow("falha ao codificar");
    const image = await competitionTable(options("falha-encode"));
    expect(image.subarray(0, 8).toString("hex")).toBe(PNG_SIGNATURE);
    expect(encode).toHaveBeenCalledTimes(2);
});
