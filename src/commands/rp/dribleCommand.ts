import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { DRIBBLE_STARS } from "../../config/rp";
import { applyDribble } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { isStreetLiveId } from "../../rp/streetMatch";
import { streetAct } from "../../rp/streetPlay";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("drible", "Drible com requisito de ★.");
    }

    buildCommand() {
        this.guildOnly().addStringOption((op) =>
            op
                .setName("tipo")
                .setDescription("Qual drible")
                .setRequired(true)
                .addChoices(
                    { name: `Caneta (${DRIBBLE_STARS.caneta}★)`, value: "caneta" },
                    { name: `Avançar (${DRIBBLE_STARS.avancar}★)`, value: "avancar" },
                    { name: `Chapéu (${DRIBBLE_STARS.chapeu}★)`, value: "chapeu" },
                    { name: `Pedalada (${DRIBBLE_STARS.pedalada}★)`, value: "pedalada" },
                    { name: `Confundir (${DRIBBLE_STARS.confundir}★)`, value: "confundir" },
                ),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const kind = interaction.options.getString("tipo", true) as keyof typeof DRIBBLE_STARS;
        if (isStreetLiveId(ctx.liveId)) return streetAct(client, interaction, ctx.liveId, { kind: "dribble", dribble: kind });
        const result = applyDribble(ctx.state, ctx.sheet, kind);
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text, ctx.state);
    }
}
