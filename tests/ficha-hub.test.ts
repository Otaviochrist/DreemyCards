import { FICHA_HUB_OPTIONS, fichaHubChoices } from "../src/rp/fichaHub";

describe("ficha hub", () => {
    it("iniciante vê criar e pode consultar carreiras", () => {
        expect(fichaHubChoices(false).map((o) => o.value)).toEqual(["criar", "carreira"]);
    });

    it("com ficha não oferece criar", () => {
        expect(fichaHubChoices(true).map((o) => o.value)).toEqual(["ver", "carreira", "atribuir_treino", "treinar", "redistribuir"]);
    });

    it("cataloga as seis ações", () => {
        expect(FICHA_HUB_OPTIONS.map((o) => o.value)).toEqual(["criar", "ver", "carreira", "atribuir_treino", "treinar", "redistribuir"]);
    });
});
