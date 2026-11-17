/**
 * DEFEITOS CONHECIDOS (auditoria completa de 2026-11-13). Estes testes afirmam defeitos que ainda existem,
 * não o comportamento desejado: quem corrigir um deles deve inverter a asserção junto com a correção.
 */
import { configOf } from "../../../competitions/config";
import type { Player } from "../../../types/player";
import { buildCatalog, generatePlayers, ownedPlayers } from "../../../controllers/playersManager";

test("R11 [defeito conhecido]: configuração JSON inválida substitui os defaults e quebra o consumidor", () => {
    const config = configOf({ zones: null, prizes: "inválido" });
    expect(() => config.zones.find(() => true)).toThrow(TypeError);
});

test("R13 [defeito conhecido]: catálogo inconsistente entrega carta invisível à coleção", () => {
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
