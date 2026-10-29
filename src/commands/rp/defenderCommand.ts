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
        super("defender", "Desarme, carrinho ou deixar um chute seguir.");
    }

    buildCommand() {
        this.guildOnly().addStringOption((op) =>
            op
                .setName("tipo")
                .setDescription("Tipo")
                .setRequired(true)
                .addChoices(
                    { name: "Desarme", value: "desarme" },
                    { name: "Carrinho", value: "carrinho" },
                    { name: "Ignorar chute", value: "ignorar" },
                ),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const value = interaction.options.getString("tipo", true);
        const kind = value === "ignorar" ? "ignorar" : value === "carrinho" ? "carrinho" : "desarme";
        if (isStreetLiveId(ctx.liveId)) return streetDefend(client, interaction, ctx.liveId, kind);
        if (kind === "ignorar") return replyError(interaction, "Não há chute pendente para ignorar.");
        const result = applyDefend(ctx.state, ctx.sheet, kind);
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text, ctx.state);
    }
}
