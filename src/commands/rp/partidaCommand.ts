import { ChatInputCommandInteraction } from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { CLUB_HUMANS_MIN } from "../../config/rp";
import { applyFitnessOnJoin } from "../../rp/play";
import { activeClubFor, clubRoster, getSheet } from "../../rp/store";
import { kickoffState } from "../../rp/types";
import { narrate, LINES } from "../../rp/templates";
import { replyError, replySuccess } from "../../ui/theme";

export default class extends Command {
    constructor() {
        super("partida", "Partida oficial do RP.");
    }

    buildCommand() {
        this.guildOnly()
            .addSubcommand((sub) => sub.setName("iniciar").setDescription("Iniciar o jogo agendado do seu clube"))
            .addSubcommand((sub) => sub.setName("status").setDescription("Ver o jogo ao vivo"));
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        if (interaction.options.getSubcommand() === "status") return this.status(client, interaction);
        return this.start(client, interaction);
    }

    private async start(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) return replyError(interaction, "Crie a ficha com `/ficha criar`.");
        if (sheet.injuryGames > 0) return replyError(interaction, `Lesionado por ${sheet.injuryGames} jogo(s).`);
        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack) return replyError(interaction, "Entre num clube primeiro.");
        const roster = await clubRoster(client, pack.club.uuid);
        const fixture = await client.prisma.dreemyrp_fixtures.findFirst({
            where: { clubId: pack.club.uuid, status: "open" },
            orderBy: { createdAt: "asc" },
        });
        if (!fixture) return replyError(interaction, "Não há jogo agendado em aberto.");
        const friendly = fixture.competition === "Amistoso";
        if (!friendly && roster.length < CLUB_HUMANS_MIN) {
            return replyError(interaction, `Mínimo de ${CLUB_HUMANS_MIN} pessoas no clube.`);
        }
        const existing = await client.prisma.dreemyrp_lives.findUnique({ where: { fixtureId: fixture.uuid } });
        if (existing) return replyError(interaction, "Este jogo já foi iniciado.");
        const fitnessIds = friendly
            ? (fixture.round
                  .split("|")[0]
                  ?.replace(/^casa:/, "")
                  .split(",")
                  .filter(Boolean) ?? [])
            : roster.map((row) => row.discordId);
        for (const discordId of fitnessIds) await applyFitnessOnJoin(client, discordId);
        const state = kickoffState(fixture.uuid, fixture.npcConst);
        const live = await client.prisma.dreemyrp_lives.create({
            data: { fixtureId: fixture.uuid, clubId: pack.club.uuid, state: state as unknown as InputJsonValue },
        });
        await client.prisma.dreemyrp_fixtures.update({
            where: { uuid: fixture.uuid },
            data: { status: "live", liveId: live.uuid },
        });
        return replySuccess(
            interaction,
            narrate(state, `${LINES.kickoff()} vs **${fixture.npcName}** (${fixture.competition} ${fixture.round}). ID \`${live.uuid}\`.`),
        );
    }

    private async status(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack) return replyError(interaction, "Sem clube.");
        const live = await client.prisma.dreemyrp_lives.findFirst({ where: { clubId: pack.club.uuid } });
        if (!live) return replyError(interaction, "Nenhum jogo ao vivo.");
        const state = live.state as { humanGoals?: number; npcGoals?: number; sector?: number; half?: number; phase?: string };
        return replySuccess(
            interaction,
            `Ao vivo \`${live.uuid}\`: ${state.humanGoals ?? 0}–${state.npcGoals ?? 0} · T${state.half} setor ${state.sector}/7 · ${state.phase}.`,
        );
    }
}
