import DreemyClient from "../client";
import { error, time } from "../functions/logger";

export function resolvePlayersInElenco(client: DreemyClient, elencoResolved: string[]) {
    if (!elencoResolved || elencoResolved.length > 10) {
        console.error(`[ ${error("Elenco")} ] ${time()} The min value of array is 1 and max value of array (in players) is 10`);
        return 0;
    };

    return new Promise((resolve, reject) => {
        const players = client.jogadores.jogadores_all;
        const userElenco = elencoResolved;
        let objectPlayers = {};

        userElenco.forEach((jogadorID: string) => {
            for (const jogador of players) {
                if (jogador.id === jogadorID) {
                    objectPlayers[jogadorID] = jogador;
                }
            }
        });

        const playerArray = Object.keys(objectPlayers).map((key) => objectPlayers[key]);
        resolve(playerArray);
    });
};

export function sliceArray(array, tamanhoMaximo) {
    const partes = [];
    for (let i = 0; i < array.length; i += tamanhoMaximo) {
        partes.push(array.slice(i, i + tamanhoMaximo));
    }
    return partes;
}