import { FICHA_HUB_OPTIONS, fichaHubChoices } from "../src/rp/fichaHub";

describe("ficha hub", () => {
    it("iniciante vê apenas criar", () => {
        expect(fichaHubChoices(false).map((o) => o.value)).toEqual(["criar"]);
    });

    it("ficha resetada vê apenas configurar", () => {
        expect(fichaHubChoices(true, true).map(({ label }) => label)).toEqual(["Configurar ficha"]);
    });

    it("com ficha não oferece criar", () => {
        expect(fichaHubChoices(true).map((o) => o.value)).toEqual(["ver", "carreira", "atribuir_treino", "treinar", "redistribuir"]);
    });

    it("cataloga as seis ações", () => {
        expect(FICHA_HUB_OPTIONS.map((o) => o.value)).toEqual(["criar", "ver", "carreira", "atribuir_treino", "treinar", "redistribuir"]);
    });
});
