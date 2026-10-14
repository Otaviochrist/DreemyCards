import { rpActionEmbed, formatRpAction } from "../../rp/actionUi";
import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applySetPiece } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { isStreetLiveId, mutateStreetMatch, rawStreetId, sideOf, streetStateOf } from "../../rp/streetMatch";
import { json } from "../../competitions/config";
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
            if (ctx.state.competition) {
                await interaction.deferReply();
                const saved = await mutateStreetMatch(client, rawStreetId(ctx.liveId), "live", (row) => {
                    const state = streetStateOf(row),
                        side = state ? sideOf(state, interaction.user.id) : null;
                    if (!state?.competition || !side || state.competition.sheets[interaction.user.id]?.position !== "gk")
                        return "Apenas o goleiro escalado pode sair do gol.";
                    if (state.phase === "penalties" || state.phase === "ended" || state.pendingAction)
                        return "Aguarde resolver a fase/lance pendente.";
                    return { state: json({ ...state, gkOut: side === "away", competition: { ...state.competition, gkOutSide: side } }) };
                });
                if (!saved.ok) return replyError(interaction, saved.error);
                const next = streetStateOf(saved.row);
                return interaction.editReply({
                    embeds: [
                        rpActionEmbed(
                            formatRpAction(
                                { kind: "gkOut" },
                                ctx.state.competition.sheets[interaction.user.id] ?? ctx.sheet,
                                ctx.state,
                                next ?? ctx.state,
                                "Goleiro saiu do gol.",
                            ),
                        ),
                    ],
                    allowedMentions: { parse: [] },
                });
            }
            const next = { ...ctx.state, gkOut: true };
            return persistAndReply(client, interaction, ctx.liveId, next, "Goleiro saiu do gol.");
        }
        if (isStreetLiveId(ctx.liveId)) return streetAct(client, interaction, ctx.liveId, { kind: "setPiece", piece: "gkLaunch" });
        const result = applySetPiece(ctx.state, ctx.sheet, "gkLaunch");
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text);
    }
}
