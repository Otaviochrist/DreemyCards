import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applyShot } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { isStreetLiveId } from "../../rp/streetMatch";
import { streetAct } from "../../rp/streetPlay";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("chute", "Chutar ao gol.");
    }

    buildCommand() {
        this.guildOnly().addStringOption((op) =>
            op
                .setName("tipo")
                .setDescription("Normal ou colocado")
                .setRequired(true)
                .addChoices({ name: "Normal (6/7 ou 7/7)", value: "normal" }, { name: "Colocado (5/7)", value: "placed" }),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const placed = interaction.options.getString("tipo", true) === "placed";
        if (isStreetLiveId(ctx.liveId)) return streetAct(client, interaction, ctx.liveId, { kind: "shot", placed });
        const result = applyShot(ctx.state, ctx.sheet, placed, false, undefined, null, "npc");
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text, ctx.state);
    }
}
