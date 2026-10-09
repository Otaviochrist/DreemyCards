import { startPayroll } from "../economy/payroll";
import { ActivityType } from "discord.js";
import DreemyClient from "../client";
import { success, time } from "../functions/logger";
import { version } from "../../package.json";

export default class ClientReadyEvent {
    constructor(private readonly client: DreemyClient) {}

    async execute(): Promise<void> {
        startPayroll(this.client.prisma);
        this.client.user?.setPresence({ activities: [{ name: "@flaxeeydeveloper", type: ActivityType.Custom }], status: "idle" });
        console.log(`[ ${success(`DreemyCards@${version}`)} ] ${time()} Pronto para uso.`);
    }
}
