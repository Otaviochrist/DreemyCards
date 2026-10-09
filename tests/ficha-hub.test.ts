import { FICHA_HUB_OPTIONS, fichaHubChoices } from "../src/rp/fichaHub";

describe("ficha hub", () => {
    it("iniciante só vê criar", () => {
        expect(fichaHubChoices(false).map((o) => o.value)).toEqual(["criar"]);
    });

    it("com ficha não oferece criar", () => {
        expect(fichaHubChoices(true).map((o) => o.value)).toEqual(["ver", "atribuir_treino", "treinar", "redistribuir"]);
    });

    it("cataloga as cinco ações", () => {
        expect(FICHA_HUB_OPTIONS.map((o) => o.value)).toEqual(["criar", "ver", "atribuir_treino", "treinar", "redistribuir"]);
    });
});
