import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applyControl } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("dominar", "Dominar a bola no chão.");
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const result = applyControl(ctx.state, ctx.sheet);
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text);
    }
}
