import { pendingDefenseLabel } from "../../rp/defenseUi";
import { startScheduledMatch } from "../../rp/scheduledMatch";
import { streetInGuild } from "../../rp/streetMatch";
import { narrationButtons } from "../../rp/narrationUi";
import { disciplineText, isSentOff } from "../../rp/discipline";
import { activeHumans } from "../../rp/streetRoster";
import { getRpTest, startRpTest, stopRpTest } from "../../rp/testSession";
import { loadSheetView } from "../../rp/play";
import { MessageFlags } from "discord.js";
import { ChatInputCommandInteraction, EmbedBuilder } from "discord.js";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { CLUB_HUMANS_MIN } from "../../config/rp";
import { liveForUser } from "../../rp/live";
import { activeClubFor, clubRoster, getSheet } from "../../rp/store";
import { sideInPossession, streetCanRepeatRotation } from "../../rp/streetEngine";
import { sideOf, streetMatchById } from "../../rp/streetMatch";
import { isStreetState, readMatchState } from "../../rp/stateJson";
import { type MatchState, type StreetMatchState } from "../../rp/types";
import { narrate, LINES } from "../../rp/templates";
import { COLORS, replyError } from "../../ui/theme";

function replyPublicStatus(interaction: ChatInputCommandInteraction, message: string, matchId?: string): Promise<unknown> {
    return interaction.reply({
        embeds: [new EmbedBuilder().setTitle("Status da partida").setColor(COLORS.brand).setDescription(message)],
        components: matchId ? [narrationButtons(matchId)] : [],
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
    const apt = discordIds.filter((id) => id !== blockedDiscordId && !isSentOff(state, id)).map((id) => `<@${id}>`);
    return `Aptos: ${apt.length ? apt.join(", ") : "ninguém"} · Inaptos pelo rodízio: ${blockedDiscordId ? `<@${blockedDiscordId}>` : "ninguém"}.`;
}

function rotationForStreet(state: StreetMatchState, side: "home" | "away", blockedDiscordId: string | null): string {
    const players = activeHumans(state, side);
    const label = side === "home" ? "Casa" : "Fora";
    if (state.phase === "ended") return `${label}: inaptos, partida encerrada.`;
    if (state.pendingControllerId) {
        return `${label}: ${players.includes(state.pendingControllerId) ? `defensor <@${state.pendingControllerId}> deve reagir` : "aguardando defesa"}.`;
    }
    if (state.ballHolder?.kind === "sheet" && players.includes(state.ballHolder.controllerId))
        return `${label}: bola com <@${state.ballHolder.controllerId}>; ele pode receber/controlar e passar a um companheiro. Demais aguardam o passe.`;
    if (sideInPossession(state) !== side) return `${label}: inaptos, sem posse.`;
    if (players.length === 0) return `${label}: sem humanos aptos; os NPCs restantes continuam jogando.`;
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
            .addSubcommand((sub) => sub.setName("status").setDescription("Ver o jogo ao vivo"))
            .addSubcommand((sub) =>
                sub
                    .setName("testar")
                    .setDescription("Testar comandos sozinho contra NPC, sem XP ou lesões")
                    .addIntegerOption((o) =>
                        o.setName("setor").setDescription("Setor inicial: 1 a 7; chute normal em 6/7").setMinValue(1).setMaxValue(7),
                    )
                    .addStringOption((o) =>
                        o
                            .setName("situacao")
                            .setDescription("Situação inicial da bola")
                            .addChoices(
                                { name: "Bola nos pés", value: "open" },
                                { name: "Receber passe rasteiro", value: "receive" },
                                { name: "Receber bola alta", value: "aerial" },
                                { name: "Defender ataque do NPC", value: "defense" },
                                { name: "Falta", value: "fk" },
                                { name: "Pênalti", value: "pen" },
                                { name: "Lateral", value: "throwin" },
                                { name: "Tiro de meta / lançamento", value: "goalkick" },
                            ),
                    )
                    .addIntegerOption((o) => o.setName("forca").setDescription("Força do NPC (padrão 0)").setMinValue(0).setMaxValue(5)),
            )
            .addSubcommand((sub) => sub.setName("encerrar-teste").setDescription("Encerrar sua partida de teste"));
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sub = interaction.options.getSubcommand();
        if (sub === "encerrar-teste") {
            stopRpTest(interaction.guildId, interaction.user.id);
            return interaction.reply({ content: "Partida de teste encerrada.", flags: MessageFlags.Ephemeral });
        }
        if (sub === "testar") {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
            const currentLive = await liveForUser(client, interaction.user.id);
            if (currentLive && currentLive.state.phase !== "ended")
                return replyError(interaction, "Você está em uma partida. Termine antes de abrir o teste.");
            const sheet = await loadSheetView(client, interaction.user.id);
            if (!sheet) return replyError(interaction, "Crie sua ficha pelo /ficha primeiro.");
            const test = startRpTest(
                interaction.guildId!,
                sheet,
                interaction.options.getInteger("setor") ?? 6,
                interaction.options.getString("situacao") ?? "open",
                interaction.options.getInteger("forca") ?? 0,
            );
            return interaction.editReply(
                `Teste liberado no setor ${test.state.sector}/7. Use os comandos normais de bola: /chute, /passe, /correr, /dominar, /drible, /cabeceio, /goleiro e /bola-parada; /defender quando o NPC estiver com a posse. As mensagens de ação são públicas. Sem XP, lesão, clube ou alteração de partida oficial. O teste dura 1h e termina ao reiniciar o bot. Use /partida testar para reposicionar a bola e /partida encerrar-teste para sair.`,
            );
        }
        if (interaction.options.getSubcommand() === "status") return this.status(client, interaction);
        return this.start(client, interaction);
    }

    private async start(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        if (!sheet) return replyError(interaction, "Crie sua ficha no menu de `/ficha`.");
        if (sheet.injuryGames > 0) return replyError(interaction, `Lesionado por ${sheet.injuryGames} jogo(s).`);
        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack) return replyError(interaction, "Entre num clube primeiro.");
        if (pack.club.ownerId !== interaction.user.id) return replyError(interaction, "Só o capitão do clube inicia a partida agendada.");
        const roster = await clubRoster(client, pack.club.uuid);
        const fixture = await client.prisma.dreemyrp_fixtures.findFirst({
            where: { clubId: pack.club.uuid, status: "open" },
            orderBy: { createdAt: "asc" },
        });
        if (!fixture)
            return replyError(
                interaction,
                "Não há jogo avulso em aberto. Para jogos de competição, confirme a escalação no painel /competicao → Escalação.",
            );
        const friendly = fixture.competition === "Amistoso";
        if (!friendly && roster.length < CLUB_HUMANS_MIN) {
            return replyError(interaction, `Mínimo de ${CLUB_HUMANS_MIN} pessoas no clube.`);
        }
        const existing = await client.prisma.dreemyrp_lives.findUnique({ where: { fixtureId: fixture.uuid } });
        if (existing) return replyError(interaction, "Este jogo já foi iniciado.");
        await interaction.deferReply();
        const live = await startScheduledMatch(client, fixture, interaction.user.id, interaction.guildId!, interaction.channelId);
        return interaction.editReply({
            embeds: [
                new EmbedBuilder()
                    .setTitle("Partida ao vivo")
                    .setColor(COLORS.brand)
                    .setDescription(
                        narrate(
                            live.state,
                            `${LINES.kickoff()} vs **${fixture.npcName}** (${fixture.competition} ${fixture.round}). ID \`${live.legacyId}\`. O adversário joga automaticamente; configure os narradores dos seus NPCs.`,
                        ),
                    ),
            ],
            components: [narrationButtons(live.uuid)],
            allowedMentions: { parse: [] },
        });
    }

    private async status(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const test = getRpTest(interaction.guildId, interaction.user.id);
        const currentForTest = test ? await liveForUser(client, interaction.user.id) : null;
        if (test && (!currentForTest || currentForTest.state.phase === "ended"))
            return replyPublicStatus(
                interaction,
                `**Partida de teste — sem XP ou lesões**\n${narrate(test.state, "Use /partida testar para reposicionar a bola.")}`,
            );
        const current = await liveForUser(client, interaction.user.id);
        if (current?.state.competition && current.state.competition.guildId !== interaction.guildId)
            return replyError(interaction, "A partida pertence a outro servidor.");
        if (current?.street) {
            const row = await streetMatchById(client, current.liveId.slice("street:".length));
            if (!row || !(await streetInGuild(client, row, interaction.guildId)))
                return replyError(interaction, "A partida pertence a outro servidor.");
        }
        if (current?.street && isStreetState(current.state)) return this.streetStatus(client, interaction, current.liveId, current.state);

        const pack = await activeClubFor(client, interaction.user.id);
        if (!pack) return replyError(interaction, "Sem clube.");
        const live =
            current && !current.street
                ? { uuid: current.liveId, state: current.state }
                : await client.prisma.dreemyrp_lives.findFirst({ where: { clubId: pack.club.uuid }, orderBy: { updatedAt: "desc" } });
        const state = readMatchState(live?.state, live ? `lives:${live.uuid}` : undefined);
        if (!live || !state) return replyError(interaction, "Nenhum jogo ao vivo.");
        if (state.phase === "ended")
            return replyPublicStatus(
                interaction,
                `**Partida encerrada${state.endedReason === "wo" ? " por W.O." : state.endedReason === "cancelled" ? " por cancelamento" : ""}.**\nPlacar final: **${state.humanGoals}–${state.npcGoals}**. Nenhuma partida ativa neste registro.`,
            );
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
                `Cartões: ${disciplineText(state)}.`,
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
            ? `Defesa: ${pendingDefenseLabel(state)}. Use /defender ou os botões${state.pendingDefenderId?.startsWith("npc:") ? "; somente o narrador desse NPC pode rolar" : "; após 3 min, um companheiro pode rolar"}.`
            : "Nenhuma defesa pendente.";
        const next = state.pendingControllerId
            ? "aguardar defesa"
            : state.phase === "penalties"
              ? "/competicao → Pênaltis"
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
            `**${state.competition ? "Partida oficial de competição" : "Amistoso"}**\n` +
                `Placar: **${state.competition?.homeName ?? "Casa"} ${state.humanGoals}–${state.npcGoals} ${state.competition?.awayName ?? "Fora"}** · ${state.half > 2 ? "PR" : "T"}${state.half > 2 ? state.half - 2 : state.half} ${state.offensiveThisHalf}/${state.actionsPerHalf ?? 21} · setor ${state.sector}/7\n` +
                `Sua posição: **${viewerSide === "home" ? "Casa" : "Fora"}** · Posse: **${possessionSide === "home" ? "Casa" : "Fora"}**\n` +
                `Próxima ação: **${next}**\n` +
                `Rodízio:\n${rotationForStreet(state, "home", blockedDiscordId)}\n${rotationForStreet(state, "away", blockedDiscordId)}\n` +
                `${pending}\n` +
                `Lesões: ${injured.length ? injured.join(", ") : "nenhuma"}\n` +
                `Cartões: ${disciplineText(state)}.`,
            row.uuid,
        );
    }
}
