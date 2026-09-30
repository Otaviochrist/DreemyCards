import {
    POSITIONS,
    VAGA_VAZIA,
    autoLineup,
    createEmptyJogadores,
    emptySlotLabels,
    isFormationComplete,
    lineupHasPlayer,
    normalizeLineup,
    refreshLineup,
    removePlayerFromLineup,
    setSlot,
    slotCandidates,
    totalSkill,
} from "../src/controllers/formationController";
import { buildCatalog } from "../src/controllers/playersManager";
import { pageOf } from "../src/functions/pagination";
import { makePlayer, makeSquad } from "./fixtures";

describe("formation", () => {
    it("starts empty and incomplete", () => {
        const lineup = createEmptyJogadores();
        expect(isFormationComplete(lineup)).toBe(false);
        expect(emptySlotLabels(lineup)).toHaveLength(11);
    });

    it("rejects formations with short arrays", () => {
        const squad = makeSquad();
        const lineup = autoLineup(squad);
        expect(isFormationComplete(lineup)).toBe(true);
        expect(isFormationComplete({ ...lineup, zag: [] })).toBe(false);
    });

    it("normalizes legacy JSON to the right array sizes", () => {
        const lineup = normalizeLineup({ gol: VAGA_VAZIA, zag: [VAGA_VAZIA] });
        expect(lineup.zag).toHaveLength(4);
        expect(lineup.mc).toHaveLength(3);
        expect(lineup.p).toHaveLength(2);
        expect(normalizeLineup(null).gol).toBe(VAGA_VAZIA);
    });

    it("sets a slot without mutating the original lineup", () => {
        const empty = createEmptyJogadores();
        const player = makePlayer({ pos: "zag" });
        const def = POSITIONS.find((position) => position.choice === "zagueiro_3")!;
        const next = setSlot(empty, def, player);
        expect(next.zag[2]).toBe(player);
        expect(empty.zag[2]).toBe(VAGA_VAZIA);
        expect(lineupHasPlayer(next, player.id)).toBe(true);
    });

    it("removes a sold player from every slot", () => {
        const squad = makeSquad();
        const lineup = autoLineup(squad);
        const sold = squad[3];
        const cleared = removePlayerFromLineup(lineup, sold.id);
        expect(lineupHasPlayer(cleared, sold.id)).toBe(false);
        expect(emptySlotLabels(cleared)).toHaveLength(1);
    });

    it("auto lineup picks the best player per position without repeating", () => {
        const weak = makePlayer({ pos: "gk", habilidade: 50 });
        const strong = makePlayer({ pos: "gk", habilidade: 90 });
        const lineup = autoLineup([weak, strong, makePlayer({ pos: "ca" })]);
        expect(lineup.gol).toBe(strong);
        expect(emptySlotLabels(lineup)).toHaveLength(9);
    });

    it("sums skill of filled slots only", () => {
        expect(totalSkill(autoLineup(makeSquad(70)))).toBe(770);
        expect(totalSkill(createEmptyJogadores())).toBe(0);
    });

    it("refreshes stored copies with the current catalog", () => {
        const stale = makePlayer({ pos: "gk", overall: 70 });
        const fresh = { ...stale, overall: 88 };
        const catalog = buildCatalog({
            bronze_players: [fresh],
            prata_players: [],
            ouro_players: [],
            especial_players: [],
            secreto_players: [],
            all_players: [fresh],
        });
        const def = POSITIONS[0];
        const lineup = refreshLineup(setSlot(createEmptyJogadores(), def, stale), catalog);
        expect(lineup.gol).toEqual(fresh);
    });

    it("lists slot candidates by position, sorted by overall then skill, excluding escalated ones", () => {
        const def = POSITIONS.find((position) => position.pos === "zag")!;
        const low = makePlayer({ pos: "zag", overall: 70, habilidade: 90 });
        const tieHigh = makePlayer({ pos: "zag", overall: 80, habilidade: 75 });
        const tieLow = makePlayer({ pos: "zag", overall: 80, habilidade: 60 });
        const escalated = makePlayer({ pos: "zag", overall: 99 });
        const otherPos = makePlayer({ pos: "mc", overall: 95 });
        const lineup = setSlot(createEmptyJogadores(), def, escalated);

        const ids = slotCandidates([low, tieLow, escalated, otherPos, tieHigh], lineup, def).map((player) => player.id);
        expect(ids).toEqual([tieHigh.id, tieLow.id, low.id]);
    });
});

describe("pagination", () => {
    it("slices pages and clamps out-of-range indexes", () => {
        const items = Array.from({ length: 30 }, (_, index) => index);
        expect(pageOf(items, 0, 25)).toMatchObject({ page: 0, totalPages: 2 });
        expect(pageOf(items, 1, 25).items).toEqual([25, 26, 27, 28, 29]);
        expect(pageOf(items, 5, 25).page).toBe(1);
        expect(pageOf(items, -1, 25).page).toBe(0);
        expect(pageOf([], 0, 25)).toEqual({ items: [], page: 0, totalPages: 1 });
    });
});
