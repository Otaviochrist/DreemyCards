import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applyDefend } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { isStreetLiveId } from "../../rp/streetMatch";
import { streetDefend } from "../../rp/streetPlay";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("defender", "Desarme, bloqueio ou carrinho.");
    }

    buildCommand() {
        this.guildOnly().addStringOption((op) =>
            op
                .setName("tipo")
                .setDescription("Tipo")
                .setRequired(true)
                .addChoices(
                    { name: "Desarme", value: "desarme" },
                    { name: "Bloqueio", value: "bloqueio" },
                    { name: "Carrinho", value: "carrinho" },
                ),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const kind = interaction.options.getString("tipo", true) as "desarme" | "bloqueio" | "carrinho";
        if (isStreetLiveId(ctx.liveId)) return streetDefend(client, interaction, ctx.liveId, kind);
        const result = applyDefend(ctx.state, ctx.sheet, kind);
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text);
    }
}
