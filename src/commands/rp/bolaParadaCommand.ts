import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applySetPiece } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("bola-parada", "Falta, pênalti ou lateral.");
    }

    buildCommand() {
        this.guildOnly().addStringOption((op) =>
            op
                .setName("tipo")
                .setDescription("Cobrança")
                .setRequired(true)
                .addChoices({ name: "Falta", value: "fk" }, { name: "Pênalti", value: "pen" }, { name: "Lateral", value: "throwin" }),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const kind = interaction.options.getString("tipo", true) as "fk" | "pen" | "throwin";
        const result = applySetPiece(ctx.state, ctx.sheet, kind);
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text);
    }
}
