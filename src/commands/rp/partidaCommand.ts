import { ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { CLUB_HUMANS_MIN } from "../../config/rp";
import { applyFitnessOnJoin } from "../../rp/play";
import { liveForUser } from "../../rp/live";
import { activeClubFor, clubRoster, getSheet } from "../../rp/store";
import { sideInPossession, streetCanRepeatRotation } from "../../rp/streetEngine";
import { sideOf, streetMatchById, streetStateOf } from "../../rp/streetMatch";
import { kickoffState, type MatchState, type StreetMatchState } from "../../rp/types";
import { narrate, LINES } from "../../rp/templates";
import { COLORS, replyError } from "../../ui/theme";

function replyPublicStatus(interaction: ChatInputCommandInteraction, message: string): Promise<unknown> {
    return interaction.reply({
        embeds: [new EmbedBuilder().setTitle("Status da partida").setColor(COLORS.brand).setDescription(message)],
        allowedMentions: { parse: [] },
    });
}

function rotationForOfficial(state: MatchState, discordIds: string[], blockedDiscordId: string | null): string {
    if (state.phase === "ended") return "Inaptos: partida encerrada.";
    if (state.possession !== "human") return "Inaptos: seu time está sem posse.";
    if (state.phase === "await_dribble") {
        const actor = state.ballHolder?.kind === "sheet" ? state.ballHolder.controllerId : null;
        return actor ? `Apto para o drible: <@${actor}> · Inaptos: demais jogadores aguardam.` : "Aguardando o jogador da bola.";
    }
    const apt = discordIds.filter((id) => id !== blockedDiscordId).map((id) => `<@${id}>`);
    return `Aptos: ${apt.length ? apt.join(", ") : "ninguém"} · Inaptos pelo rodízio: ${blockedDiscordId ? `<@${blockedDiscordId}>` : "ninguém"}.`;
}

function rotationForStreet(state: StreetMatchState, side: "home" | "away", blockedDiscordId: string | null): string {
    const players = side === "home" ? state.homePlayers : state.awayPlayers;
    const label = side === "home" ? "Casa" : "Fora";
    if (state.phase === "ended") return `${label}: inaptos, partida encerrada.`;
    if (state.pendingControllerId) {
        return `${label}: ${players.includes(state.pendingControllerId) ? `defensor <@${state.pendingControllerId}> deve reagir` : "aguardando defesa"}.`;
    }
    if (sideInPossession(state) !== side) return `${label}: inaptos, sem posse.`;
    if (streetCanRepeatRotation(state, side)) {
        return `${label}: aptos ${players.map((id) => `<@${id}>`).join(", ")} · NPCs completam o time; o humano pode agir novamente.`;
    }
    if (state.phase === "await_dribble") {
        const actor = state.ballHolder?.kind === "sheet" ? state.ballHolder.controllerId : null;
        return `${label}: ${actor && players.includes(actor) ? `apto para o drible <@${actor}>` : "aguardando o jogador da bola"}; demais inaptos.`;
    }
    const apt = players.filter((id) => id !== blockedDiscordId).map((id) => `<@${id}>`);
    return `${label}: aptos ${apt.length ? apt.join(", ") : "ninguém"} · inaptos pelo rodízio ${blockedDiscordId && players.includes(blockedDiscordId) ? `<@${blockedDiscordId}>` : "ninguém"}.`;
}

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
        if (!sheet) return replyError(interaction, "Crie sua ficha no menu de `/ficha`.");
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
        return replyPublicStatus(
            interaction,
            narrate(state, `${LINES.kickoff()} vs **${fixture.npcName}** (${fixture.competition} ${fixture.round}). ID \`${live.uuid}\`.`),
        );
    }

    private async status(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const current = await liveForUser(client, interaction.user.id);
        if (current?.street) return this.streetStatus(client, interaction, current.liveId, current.state as StreetMatchState);

        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack) return replyError(interaction, "Sem clube.");
        const live = await client.prisma.dreemyrp_lives.findFirst({ where: { clubId: pack.club.uuid } });
        if (!live) return replyError(interaction, "Nenhum jogo ao vivo.");
        const state = live.state as MatchState;
        const roster = await clubRoster(client, pack.club.uuid);
        const sheets = await Promise.all(roster.map((member) => getSheet(client, member.discordId)));
        const injured = sheets
            .filter((sheet): sheet is NonNullable<typeof sheet> => Boolean(sheet?.injuryGames))
            .map((sheet) => `<@${sheet.discordId}> (${sheet.injuryGames})`);
        const blockedSheetId = state.lastActorKey?.startsWith("s:") ? state.lastActorKey.slice(2) : null;
        const blockedDiscordId = sheets.find((sheet) => sheet?.uuid === blockedSheetId)?.discordId ?? null;
        const next =
            state.phase === "await_dribble"
                ? "o mesmo jogador deve usar /drible"
                : state.phase === "await_control"
                  ? "/dominar ou /cabeceio"
                  : state.phase;
        return replyPublicStatus(
            interaction,
            "**Partida oficial**\n" +
                `Placar: **${state.humanGoals}–${state.npcGoals}** · T${state.half} ${state.offensiveThisHalf}/21 · setor ${state.sector}/7\n` +
                `Posse: **${state.possession === "human" ? "seu time" : "adversário"}** · Próximo: **${next}**\n` +
                `Rodízio: ${rotationForOfficial(
                    state,
                    roster.map((member) => member.discordId),
                    blockedDiscordId,
                )}\n` +
                `Lesões: ${injured.length ? injured.join(", ") : "nenhuma"}\n` +
                "Cartões: não há cartões implementados nesta partida.",
        );
    }

    private async streetStatus(client: DreemyClient, interaction: ChatInputCommandInteraction, liveId: string, state: StreetMatchState) {
        const row = await streetMatchById(client, liveId.slice("street:".length));
        if (!row) return replyError(interaction, "Amistoso não encontrado.");
        const allPlayers = [...new Set([...state.homePlayers, ...state.awayPlayers])];
        const sheets = await Promise.all(allPlayers.map((discordId) => getSheet(client, discordId)));
        const injured = sheets
            .filter((sheet): sheet is NonNullable<typeof sheet> => Boolean(sheet?.injuryGames))
            .map((sheet) => `<@${sheet.discordId}> (${sheet.injuryGames})`);
        const viewerSide = sideOf(state, interaction.user.id);
        const possessionSide = sideInPossession(state);
        const blockedSheetId = state.lastActorKey?.startsWith("s:") ? state.lastActorKey.slice(2) : null;
        const blockedDiscordId = sheets.find((sheet) => sheet?.uuid === blockedSheetId)?.discordId ?? null;
        const pending = state.pendingControllerId
            ? `Defesa de <@${state.pendingControllerId}>: /defender ou botões; após 3 min, um companheiro pode rolar.`
            : "Nenhuma defesa pendente.";
        const next = state.pendingControllerId
            ? "aguardar defesa"
            : state.phase === "await_dribble"
              ? "o mesmo jogador deve usar /drible"
              : state.phase === "await_control"
                ? "/dominar ou /cabeceio"
                : state.phase === "dead"
                  ? "/bola-parada"
                  : state.phase === "ended"
                    ? "partida encerrada"
                    : possessionSide === viewerSide
                      ? "/passe, /correr, /drible, /chute..."
                      : "aguardar a posse ou defender";
        return replyPublicStatus(
            interaction,
            "**Amistoso**\n" +
                `Placar: **Casa ${state.humanGoals}–${state.npcGoals} Fora** · T${state.half} ${state.offensiveThisHalf}/21 · setor ${state.sector}/7\n` +
                `Sua posição: **${viewerSide === "home" ? "Casa" : "Fora"}** · Posse: **${possessionSide === "home" ? "Casa" : "Fora"}**\n` +
                `Próxima ação: **${next}**\n` +
                `Rodízio:\n${rotationForStreet(state, "home", blockedDiscordId)}\n${rotationForStreet(state, "away", blockedDiscordId)}\n` +
                `${pending}\n` +
                `Lesões: ${injured.length ? injured.join(", ") : "nenhuma"}\n` +
                "Cartões: não há cartões implementados nesta partida.",
        );
    }
}
