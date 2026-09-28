import DreemyClient from "../client";
import { cards2client } from "../controllers/playersManager";
import { success, time } from "../functions/logger";
import { generatePlayer, randomizeCards } from "../controllers/playersManager";
import { ActivityType } from "discord.js";
export default class ClientReadyEvent { 
    client: DreemyClient;
    constructor(client: DreemyClient) { this.client = client };
    async execute() {

        this.client.user.setPresence({ activities: [{ name: "@flaxeeydeveloper", type: ActivityType.Custom }], status: 'idle'})
        // const card_raridades: Array<string> = ["bronze", "prata", "ouro", "especial", "secreto"];
        // const raridades_chances: Array<number> = [55, 27, 14, 2, 1];
        // var randomize = randomizeCards(card_raridades, raridades_chances);
        // var generate = generatePlayer(this.client, randomize);
        // console.log(parseInt(generate.id));



        console.log(`[ ${success(`DreemyCards@${require("../../package.json").version}`)} ] ${time()} Ready to use.`)
    };
};