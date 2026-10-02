import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applySetPiece } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { isStreetLiveId } from "../../rp/streetMatch";
import { streetAct } from "../../rp/streetPlay";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("goleiro", "Ações de goleiro.");
    }

    buildCommand() {
        this.guildOnly().addStringOption((op) =>
            op
                .setName("tipo")
                .setDescription("Ação")
                .setRequired(true)
                .addChoices({ name: "Lançamento (+2, bola alta)", value: "gkLaunch" }, { name: "Sair do gol", value: "sair" }),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const tipo = interaction.options.getString("tipo", true);
        if (tipo === "sair") {
            const next = { ...ctx.state, gkOut: true };
            return persistAndReply(client, interaction, ctx.liveId, next, "Goleiro saiu do gol.");
        }
        if (isStreetLiveId(ctx.liveId)) return streetAct(client, interaction, ctx.liveId, { kind: "setPiece", piece: "gkLaunch" });
        const result = applySetPiece(ctx.state, ctx.sheet, "gkLaunch");
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text);
    }
}
