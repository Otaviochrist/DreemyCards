import {
    buildCatalog,
    findPlayer,
    generatePlayers,
    normalizeName,
    ownedPlayers,
    searchPlayers,
    displayName,
} from "../src/controllers/playersManager";
import { weightedPick } from "../src/functions/random";
import type { Player } from "../src/types/player";
import { makePlayer } from "./fixtures";

function catalogOf(players: Player[]) {
    const byRarity = (rarity: Player["raridade"]) => players.filter((player) => player.raridade === rarity);
    return buildCatalog({
        bronze_players: byRarity("bronze"),
        prata_players: byRarity("prata"),
        ouro_players: byRarity("ouro"),
        especial_players: byRarity("especial"),
        secreto_players: byRarity("secreto"),
        all_players: players,
    });
}

describe("catalog", () => {
    const pele = makePlayer({ nome: "Pelé", raridade: "secreto", overall: 99 });
    const julio = makePlayer({ nome: "Júlio César", raridade: "ouro" });
    const bronzes = Array.from({ length: 10 }, (_, index) => makePlayer({ nome: `Bronze ${index}` }));
    const catalog = catalogOf([pele, julio, ...bronzes]);

    it("normalizes names ignoring accents, case and spaces", () => {
        expect(normalizeName("  JÚLIO   César ")).toBe("julio cesar");
    });

    it("finds by id or by accent-insensitive name", () => {
        expect(findPlayer(catalog, pele.id)).toBe(pele);
        expect(findPlayer(catalog, "pele")).toBe(pele);
        expect(findPlayer(catalog, "julio cesar")).toBe(julio);
        expect(findPlayer(catalog, "ninguém")).toBeUndefined();
    });

    it("ignores invalid catalog entries", () => {
        const broken = buildCatalog({
            bronze_players: [null, { foo: 1 }],
            prata_players: [],
            ouro_players: [],
            especial_players: [],
            secreto_players: [],
            all_players: [null, pele],
        });
        expect(broken.all).toEqual([pele]);
        expect(broken.byRarity.bronze).toEqual([]);
    });

    it("resolves owned players once each, skipping unknown ids", () => {
        expect(ownedPlayers(catalog, [pele.id, pele.id, "missing", julio.id])).toEqual([pele, julio]);
    });

    it("suggests prefix matches before substring matches", () => {
        const names = searchPlayers(catalog.all, "bronze 1").map((player) => player.nome);
        expect(names[0]).toBe("Bronze 1");
        expect(searchPlayers(catalog.all, "cesar")).toEqual([julio]);
        expect(searchPlayers(catalog.all, "", 3)).toHaveLength(3);
    });

    it("draws unique players sorted by overall", () => {
        const drawn = generatePlayers(catalog, [100, 0, 0, 0, 0], 3);
        expect(drawn).toHaveLength(3);
        expect(new Set(drawn.map((player) => player.nome)).size).toBe(3);
        expect(drawn.every((player) => player.raridade === "bronze")).toBe(true);
    });

    it("throws when the catalog cannot supply enough unique cards", () => {
        expect(() => generatePlayers(catalog, [0, 0, 0, 0, 100], 2)).toThrow();
    });

    it("strips nicknames in parentheses", () => {
        expect(displayName("Ronaldo (R9)")).toBe("Ronaldo");
    });
});

describe("weightedPick", () => {
    it("never picks zero weights", () => {
        for (let roll = 0; roll < 1; roll += 0.05) {
            expect(weightedPick(["a", "b", "c"], [0, 1, 0], () => roll)).toBe("b");
        }
    });

    it("respects cumulative weights", () => {
        expect(weightedPick(["a", "b"], [3, 1], () => 0.7)).toBe("a");
        expect(weightedPick(["a", "b"], [3, 1], () => 0.8)).toBe("b");
    });

    it("returns undefined without positive weights", () => {
        expect(weightedPick(["a"], [0])).toBeUndefined();
    });
});
