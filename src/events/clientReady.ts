import { startPlayerRoleSync } from "../rp/playerRoles";
import { startNationalityRoleRetry } from "../rp/nationality";
import { startGoalPublisher } from "../rp/goalPublisher";
import { startStreetBots } from "../rp/streetRuntime";
import { startOverviewPublisher } from "../rp/overviewPublisher";
import { startPayroll } from "../economy/payroll";
import { startCompetitions } from "../competitions/runtime";
import { ActivityType } from "discord.js";
import DreemyClient from "../client";
import { success, time } from "../functions/logger";
import { version } from "../../package.json";

export default class ClientReadyEvent {
    constructor(private readonly client: DreemyClient) {}

    async execute(): Promise<void> {
        startPlayerRoleSync(this.client);
        startNationalityRoleRetry(this.client);
        startPayroll(this.client.prisma);
        startCompetitions(this.client);
        startStreetBots(this.client);
        startOverviewPublisher(this.client);
        startGoalPublisher(this.client);
        this.client.user?.setPresence({ activities: [{ name: "@flaxeeydeveloper", type: ActivityType.Custom }], status: "idle" });
        console.log(`[ ${success(`DreemyCards@${version}`)} ] ${time()} Pronto para uso.`);
    }
}
