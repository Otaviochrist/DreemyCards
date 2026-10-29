import { actingId, selectedActor } from "../../rp/actorContext";
import { canControl, characterSide } from "../../rp/narration";
import { rpActionMessage, formatRpAction } from "../../rp/actionUi";
import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applyKeeperAngle, applySetPiece } from "../../rp/engine";
import { persistAndReply, requireLive } from "../../rp/play";
import { isStreetLiveId, mutateStreetMatch, rawStreetId, streetStateOf } from "../../rp/streetMatch";
import { actionRandom } from "../../rp/rollRandom";
import { toSideView, fromSideView } from "../../rp/streetEngine";
import { json } from "../../competitions/config";
import { streetAct, streetDefend } from "../../rp/streetPlay";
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
                .addChoices(
                    { name: "Lançamento (+2, bola alta)", value: "gkLaunch" },
                    { name: "Sair do gol", value: "sair" },
                    { name: "Defesa GK", value: "defesa" },
                ),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const tipo = interaction.options.getString("tipo", true);
        if (tipo === "defesa") {
            if (!isStreetLiveId(ctx.liveId)) return replyError(interaction, "Não há defesa de goleiro pendente nesta partida.");
            const { oppositionAttr } = await import("../../rp/streetEngine");
            const { streetMatchById } = await import("../../rp/streetMatch");
            const row = await streetMatchById(client, rawStreetId(ctx.liveId));
            const state = row ? streetStateOf(row) : null;
            const attr = state?.pendingAction ? oppositionAttr(state.pendingAction.action) : null;
            if (!attr || !["defesaGk", "defesaFalta", "defesaPenalti"].includes(attr))
                return replyError(interaction, "Este lance ainda não aguarda defesa do goleiro.");
            return streetDefend(client, interaction, ctx.liveId, "desarme");
        }
        if (tipo === "sair") {
            if (isStreetLiveId(ctx.liveId)) {
                if (!interaction.deferred) await interaction.deferReply();
                let text = "";
                const saved = await mutateStreetMatch(client, rawStreetId(ctx.liveId), "live", (row) => {
                    const state = streetStateOf(row);
                    const side = state ? characterSide(state, actingId(interaction.user.id)) : null;
                    const selected = selectedActor();
                    if (
                        selected &&
                        state &&
                        (selected.revision !== state.narration?.revision || !canControl(state, interaction.user.id, selected.characterId))
                    )
                        return "A atribuição mudou. Envie o comando novamente.";
                    if (!state || !side) return "Você não está nesta partida.";
                    const sheet = ctx.sheet;
                    const view = toSideView(state, side);
                    const result = applyKeeperAngle(view, sheet, actionRandom);
                    if (!result.ok) return result.error;
                    text = formatRpAction({ kind: "gkOut" }, sheet, view, result.state, result.text);
                    return { state: json(fromSideView(result.state, side, state)) };
                });
                if (!saved.ok) return replyError(interaction, saved.error);
                return interaction.editReply({ attachments: [], ...rpActionMessage(text), components: [], allowedMentions: { parse: [] } });
            }
            const result = applyKeeperAngle(ctx.state, ctx.sheet, actionRandom);
            if (!result.ok) return replyError(interaction, result.error);
            return persistAndReply(client, interaction, ctx.liveId, result.state, result.text, ctx.state);
        }
        if (isStreetLiveId(ctx.liveId)) return streetAct(client, interaction, ctx.liveId, { kind: "setPiece", piece: "gkLaunch" });
        const result = applySetPiece(ctx.state, ctx.sheet, "gkLaunch");
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text, ctx.state);
    }
}
