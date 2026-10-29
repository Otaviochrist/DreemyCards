import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applyHeader } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { isStreetLiveId } from "../../rp/streetMatch";
import { streetAct } from "../../rp/streetPlay";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("cabeceio", "Cabeceio (bola alta).");
    }

    buildCommand() {
        this.guildOnly().addStringOption((op) =>
            op
                .setName("tipo")
                .setDescription("Estilo")
                .setRequired(true)
                .addChoices({ name: "Domínio", value: "dominio" }, { name: "Passe", value: "passe" }, { name: "Chute", value: "chute" }),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const kind = interaction.options.getString("tipo", true) as "chute" | "dominio" | "passe";
        if (isStreetLiveId(ctx.liveId)) return streetAct(client, interaction, ctx.liveId, { kind: "header", header: kind });
        const result = applyHeader(ctx.state, ctx.sheet, kind);
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text, ctx.state);
    }
}
