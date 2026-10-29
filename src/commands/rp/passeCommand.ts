import { isRpTestId } from "../../rp/testSession";
import { ChatInputCommandInteraction } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { applyPass } from "../../rp/engine";
import { persistAndReply, requireLive, loadSheetView } from "../../rp/play";
import { clubRoster } from "../../rp/store";
import { isStreetLiveId } from "../../rp/streetMatch";
import { streetAct } from "../../rp/streetPlay";
import { replyError } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("passe", "Passe no RP.");
    }

    buildCommand() {
        this.guildOnly()
            .addStringOption((op) =>
                op
                    .setName("tipo")
                    .setDescription("Curto ou longo")
                    .setRequired(true)
                    .addChoices({ name: "Curto (+1 setor)", value: "short" }, { name: "Longo (+2, bola alta)", value: "long" }),
            )
            .addUserOption((o) => o.setName("destino").setDescription("Jogador escalado para receber; vazio escolhe um companheiro"));
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const ctx = await requireLive(client, interaction);
        if ("error" in ctx) return replyError(interaction, ctx.error);
        const kind = interaction.options.getString("tipo", true) as "short" | "long";
        if (isStreetLiveId(ctx.liveId))
            return streetAct(client, interaction, ctx.liveId, {
                kind: "pass",
                pass: kind,
                targetId: interaction.options.getUser("destino")?.id,
            });
        const roster = isRpTestId(ctx.liveId) ? [] : await clubRoster(client, ctx.clubId);
        const targetId = interaction.options.getUser("destino")?.id ?? roster.find((m) => m.discordId !== interaction.user.id)?.discordId;
        if (targetId && !roster.some((m) => m.discordId === targetId))
            return replyError(interaction, "Escolha um jogador do mesmo clube para receber.");
        const target = targetId ? await loadSheetView(client, targetId) : null;
        const result = applyPass(
            ctx.state,
            ctx.sheet,
            kind,
            target ? { kind: "sheet", sheetId: target.id, controllerId: target.discordId } : null,
        );
        if (!result.ok) return replyError(interaction, result.error);
        return persistAndReply(client, interaction, ctx.liveId, result.state, result.text, ctx.state);
    }
}
