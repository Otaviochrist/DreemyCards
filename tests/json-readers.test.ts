import { readLineup, readMatchResult, readWorkflow } from "../src/competitions/json";
import { resetJsonWarnings } from "../src/functions/jsonGuards";
import { readDiceState, readMatchState, readStreetRecord, readStreetState } from "../src/rp/stateJson";
import { emptyDice, kickoffState, streetKickoffState, type SheetView } from "../src/rp/types";

let warn: jest.SpyInstance;
beforeEach(() => {
    resetJsonWarnings();
    warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => warn.mockRestore());

const warned = () => warn.mock.calls.map((call) => String(call[0]));

const sheet = (discordId: string): SheetView => ({
    id: `s-${discordId}`,
    discordId,
    position: "ca",
    dice: emptyDice(),
    fintas: 3,
    skillId: null,
    trained: ["chute"],
});
const side = (captain: string) => ({
    captain,
    players: [captain],
    sheets: [sheet(captain)],
    resting: [{ sheetId: "s-x", games: 1 }],
    ready: true,
    clubId: null,
});

describe("readWorkflow", () => {
    it("lê um workflow válido sem avisos", () => {
        const value = { version: 1, confirmed: ["clubes", "regras"], activeRound: 3, closedRound: 2, revision: 7, finalOrder: ["a"] };
        expect(readWorkflow(value)).toEqual(value);
        expect(warn).not.toHaveBeenCalled();
    });

    it("preenche o padrão em rascunho novo ({} ou null) sem avisar", () => {
        const empty = { confirmed: [], activeRound: 0, closedRound: 0, revision: 0 };
        expect(readWorkflow({})).toEqual(empty);
        expect(readWorkflow(null)).toEqual(empty);
        expect(readWorkflow(undefined)).toEqual(empty);
        expect(warn).not.toHaveBeenCalled();
    });

    it("completa um workflow legado parcial e preserva chaves desconhecidas", () => {
        expect(readWorkflow({ activeRound: 2, legacyFlag: true })).toEqual({
            confirmed: [],
            activeRound: 2,
            closedRound: 0,
            revision: 0,
            legacyFlag: true,
        });
        expect(warn).not.toHaveBeenCalled();
    });

    it("descarta campos corrompidos com aviso e sem lançar", () => {
        const result = readWorkflow({ version: 2, confirmed: ["clubes", "x", 3], activeRound: -1, revision: "5", finalOrder: [1] });
        expect(result).toEqual({ confirmed: ["clubes"], activeRound: 0, closedRound: 0, revision: 0 });
        expect(warned()[0]).toMatch(/^\[jsonReader\] readWorkflow: campos inválidos/);
    });

    it("trata JSON que não é objeto como rascunho, com aviso", () => {
        expect(readWorkflow("quebrado")).toEqual({ confirmed: [], activeRound: 0, closedRound: 0, revision: 0 });
        expect(readWorkflow([1, 2])).toEqual({ confirmed: [], activeRound: 0, closedRound: 0, revision: 0 });
        expect(warned().some((line) => line.includes("workflow não é um objeto"))).toBe(true);
    });
});

describe("readLineup", () => {
    it("lê uma escalação válida", () => {
        const value = { home: side("a"), away: side("b") };
        expect(readLineup(value)).toEqual(value);
        expect(warn).not.toHaveBeenCalled();
    });

    it("jogo não escalado ({}, null, undefined) vira escalação vazia sem aviso", () => {
        expect(readLineup({})).toEqual({});
        expect(readLineup(null)).toEqual({});
        expect(readLineup(undefined)).toEqual({});
        expect(warn).not.toHaveBeenCalled();
    });

    it("mantém o lado válido e descarta o lado sem fichas", () => {
        const result = readLineup({ home: side("a"), away: { captain: "b", players: ["b"] } }, "fixture:f1");
        expect(result).toEqual({ home: side("a") });
        expect(warned()).toEqual(["[jsonReader] readLineup: lado away malformado foi descartado (fixture:f1)"]);
    });

    it("completa um lado legado que só tem fichas, sem liberar a partida", () => {
        const result = readLineup({ home: { sheets: [sheet("a")] } }, "fixture:f2");
        expect(result.home).toEqual({ sheets: [sheet("a")], captain: "", players: ["a"], resting: [], ready: false, clubId: null });
        expect(warned()).toEqual([
            "[jsonReader] readLineup: lado home legado completado: captain, players, resting, ready, clubId (fixture:f2)",
        ]);
    });

    it("descarta o lado com ficha corrompida", () => {
        const broken = { ...side("a"), sheets: [{ id: "s", discordId: 1 }] };
        expect(readLineup({ home: broken })).toEqual({});
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it("não lança com JSON corrompido", () => {
        expect(readLineup(42)).toEqual({});
        expect(readLineup("x")).toEqual({});
        expect(warned().some((line) => line.includes("escalação não é um objeto"))).toBe(true);
    });
});

describe("readMatchResult", () => {
    it("lê um resultado completo e preserva estatísticas opacas", () => {
        const value = { homeGoals: 2, awayGoals: 1, winnerId: "t1", playerStatistics: { version: 1 }, playerActions: { version: 1 } };
        expect(readMatchResult(value)).toEqual(value);
        expect(warn).not.toHaveBeenCalled();
    });

    it("mantém a ausência de playerStatistics em resultado legado", () => {
        const result = readMatchResult({ homeGoals: 0, awayGoals: 0 });
        expect(result).toEqual({ homeGoals: 0, awayGoals: 0 });
        expect(Object.hasOwn(result!, "playerStatistics")).toBe(false);
    });

    it("omite campos numéricos inválidos com aviso", () => {
        expect(readMatchResult({ homeGoals: "2", awayGoals: -1, wo: "sim", winnerId: 5 })).toEqual({});
        expect(warned()[0]).toContain("campos inválidos omitidos: homeGoals, awayGoals, wo, winnerId");
    });

    it("devolve null para ausente e para não-objeto", () => {
        expect(readMatchResult(null)).toBeNull();
        expect(readMatchResult(undefined)).toBeNull();
        expect(warn).not.toHaveBeenCalled();
        expect(readMatchResult([1])).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
    });
});

describe("readMatchState", () => {
    it("devolve a mesma referência para um estado válido", () => {
        const state = kickoffState("f", 3);
        expect(readMatchState(state)).toBe(state);
        expect(warn).not.toHaveBeenCalled();
    });

    it("null/undefined significam sem estado, sem aviso", () => {
        expect(readMatchState(null)).toBeNull();
        expect(readMatchState(undefined)).toBeNull();
        expect(warn).not.toHaveBeenCalled();
    });

    it("rejeita estado legado sem campos centrais", () => {
        expect(readMatchState({ sector: 4, humanGoals: 0 }, "lives:l1")).toBeNull();
        expect(warned()[0]).toBe("[jsonReader] readMatchState: campos centrais inválidos: npcGoals, half, possession, phase (lives:l1)");
    });

    it("descarta overview corrompido e preserva o restante", () => {
        const state = { ...kickoffState("f", 3), overview: { events: "x" } };
        const result = readMatchState(state);
        expect(result).not.toBeNull();
        expect(result!.overview).toBeUndefined();
        expect(result!.scheduledId).toBe("f");
        expect(state.overview).toEqual({ events: "x" });
        expect(warned()[0]).toContain("overview corrompido");
    });

    it("não lança com JSON corrompido", () => {
        for (const value of ["x", 1, true, []]) expect(readMatchState(value)).toBeNull();
        expect(warn).toHaveBeenCalled();
    });
});

describe("readStreetState e readStreetRecord", () => {
    it("lê uma partida de rua válida", () => {
        const state = streetKickoffState("m", "a", "b", ["a"], ["b"], 3);
        expect(readStreetState(state)).toBe(state);
        expect(warn).not.toHaveBeenCalled();
    });

    it("lobby (sem matchType) não é partida e não gera aviso", () => {
        const lobby = { ready: { home: false, away: false }, invited: {} };
        expect(readStreetState(lobby)).toBeNull();
        expect(readStreetRecord(lobby)).toBe(lobby);
        expect(warn).not.toHaveBeenCalled();
    });

    it("rejeita partida de rua com elenco corrompido", () => {
        const state = { ...streetKickoffState("m", "a", "b", ["a"], ["b"], 3), homePlayers: "a" };
        expect(readStreetState(state, "street:m")).toBeNull();
        expect(warned()[0]).toBe("[jsonReader] readStreetState: campos de rua inválidos: homePlayers (street:m)");
    });

    it("readStreetRecord devolve null para ausente e avisa para não-objeto", () => {
        expect(readStreetRecord(null)).toBeNull();
        expect(warn).not.toHaveBeenCalled();
        expect(readStreetRecord("x")).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);
    });
});

describe("readDiceState", () => {
    it("lê e limita os dados válidos", () => {
        const dice = readDiceState({ ...emptyDice(13), chute: 99 });
        expect(dice.passe).toBe(13);
        expect(dice.chute).toBe(17);
        expect(warn).not.toHaveBeenCalled();
    });

    it("funde o chuteColocado legado e completa atributos ausentes", () => {
        const dice = readDiceState({ chute: 12, chuteColocado: 15 });
        expect(dice.chute).toBe(15);
        expect(dice.passe).toBe(12);
        expect(warn).not.toHaveBeenCalled();
    });

    it("atributo corrompido volta ao padrão com aviso", () => {
        const dice = readDiceState({ passe: "abc", drible: 14 }, "sheet:s1");
        expect(dice.passe).toBe(12);
        expect(dice.drible).toBe(14);
        expect(warned()[0]).toBe("[jsonReader] readDiceState: atributos inválidos (passe) voltaram ao padrão (sheet:s1)");
    });

    it("null e não-objeto devolvem o padrão com aviso; undefined é silencioso", () => {
        expect(readDiceState(undefined)).toEqual(emptyDice());
        expect(warn).not.toHaveBeenCalled();
        expect(readDiceState(null)).toEqual(emptyDice());
        expect(readDiceState("x")).toEqual(emptyDice());
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it("emite cada aviso distinto uma única vez", () => {
        readDiceState(null, "sheet:s1");
        readDiceState(null, "sheet:s1");
        expect(warn).toHaveBeenCalledTimes(1);
    });
});
