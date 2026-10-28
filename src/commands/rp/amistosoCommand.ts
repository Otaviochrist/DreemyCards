import { loadSheetView } from "../../rp/play";
import { withStreetBots } from "../../rp/streetRoster";
import { narrationButtons } from "../../rp/narrationUi";
import { newNarration, npcSide } from "../../rp/narration";
import { announceStreetDefenseRoll } from "../../rp/rollFlow";
import { rpActionMessage } from "../../rp/actionUi";
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChatInputCommandInteraction,
    EmbedBuilder,
    MessageFlags,
    UserSelectMenuBuilder,
    type ButtonInteraction,
    type Interaction,
    type UserSelectMenuInteraction,
} from "discord.js";
import type { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { getSheet } from "../../rp/store";
import {
    busyElsewhere,
    createStreetMatch,
    lobbyExpired,
    lobbyState,
    mutateStreetMatch,
    playersForSide,
    STREET_LOBBY_MS,
    STREET_SIDE_MAX,
    streetMatchById,
    streetInGuild,
    type StreetMatchRow,
} from "../../rp/streetMatch";
import { isRolloverId, resolvePending, rolloverUuid } from "../../rp/streetPlay";
import { streetKickoffState, type StreetLobbyState, type StreetSide } from "../../rp/types";
import type { StreetDefenseKind } from "../../rp/streetEngine";
import { replyError } from "../../ui/theme";

const NPC_CONST_MAX = 5;
const SIDE_LABEL: Record<StreetSide, string> = { home: "Casa", away: "Fora" };

function lobbyJson(state: StreetLobbyState): Prisma.InputJsonValue {
    return state as unknown as Prisma.InputJsonValue;
}

function expiresAt(row: StreetMatchRow): string {
    return `<t:${Math.floor((row.createdAt.getTime() + STREET_LOBBY_MS) / 1000)}:R>`;
}

function invitedFor(state: StreetLobbyState, side: StreetSide): string[] {
    return Object.entries(state.invited)
        .filter(([, invitedSide]) => invitedSide === side)
        .map(([id]) => id);
}

function teamLines(row: StreetMatchRow, side: StreetSide): string {
    const captain = side === "home" ? row.homeCaptain : row.awayCaptain;
    const players = playersForSide(row, side);
    const humans = players.map((id) => (id === captain ? `<@${id}> (capitão)` : `<@${id}>`)).join("\n");
    const npcs = STREET_SIDE_MAX - players.length;
    return `${humans}${npcs > 0 ? `\n+ ${npcs} NPC` : ""}`;
}

function challengeEmbed(row: StreetMatchRow): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle("Desafio de amistoso")
        .setDescription(
            `<@${row.homeCaptain}> desafiou <@${row.challengedId}>.\n` +
                `Força dos NPCs (os dois lados): **${row.npcConst}**\n` +
                `Ao aceitar, você vira capitão de Fora. Expira ${expiresAt(row)}.`,
        );
}

function challengeButtons(uuid: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`street:accept:${uuid}`).setLabel("Aceitar").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`street:reject:${uuid}`).setLabel("Recusar").setStyle(ButtonStyle.Danger),
    );
}

function lobbyEmbed(row: StreetMatchRow): EmbedBuilder {
    const state = lobbyState(row);
    const pending = Object.keys(state.invited).map((id) => `<@${id}> (${SIDE_LABEL[state.invited[id]]})`);
    const ready = (side: StreetSide) => (state.ready[side] ? "pronto" : "montando");
    return new EmbedBuilder()
        .setTitle("Amistoso")
        .setDescription(`Força dos NPCs: **${row.npcConst}** · expira ${expiresAt(row)}`)
        .addFields(
            { name: `Casa (${ready("home")})`, value: teamLines(row, "home"), inline: true },
            { name: `Fora (${ready("away")})`, value: teamLines(row, "away"), inline: true },
            { name: "Convites pendentes", value: pending.length ? pending.join("\n") : "Nenhum" },
        );
}

function lobbyButtons(uuid: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`street:invite:${uuid}:home`).setLabel("Convidar (Casa)").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`street:invite:${uuid}:away`).setLabel("Convidar (Fora)").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`street:ready:${uuid}:home`).setLabel("Pronto (Casa)").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`street:ready:${uuid}:away`).setLabel("Pronto (Fora)").setStyle(ButtonStyle.Primary),
    );
}

function liveEmbed(row: StreetMatchRow): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle("Amistoso ao vivo")
        .setDescription("A Casa sai com a bola. Use `/passe`, `/correr`, `/drible`, `/chute`... e `/defender` quando for chamado.")
        .addFields(
            { name: "Casa", value: teamLines(row, "home"), inline: true },
            { name: "Fora", value: teamLines(row, "away"), inline: true },
        );
}

async function refreshLobbyMessage(client: DreemyClient, row: StreetMatchRow): Promise<void> {
    if (!row.channelId || !row.messageId) return;
    const channel = await client.channels.fetch(row.channelId).catch(() => null);
    if (!channel?.isTextBased()) return;
    const message = await channel.messages.fetch(row.messageId).catch(() => null);
    if (!message) return;
    const payload =
        row.status === "live"
            ? { content: "", embeds: [liveEmbed(row)], components: [narrationButtons(row.uuid)] }
            : { content: "", embeds: [lobbyEmbed(row)], components: [lobbyButtons(row.uuid), narrationButtons(row.uuid)] };
    await message.edit(payload).catch(() => undefined);
}

async function expireLobby(client: DreemyClient, uuid: string): Promise<void> {
    const result = await mutateStreetMatch(client, uuid, "lobby", () => ({ status: "cancelled" }));
    if (!result.ok || !result.row.channelId || !result.row.messageId) return;
    const channel = await client.channels.fetch(result.row.channelId).catch(() => null);
    if (!channel?.isTextBased()) return;
    const message = await channel.messages.fetch(result.row.messageId).catch(() => null);
    await message?.edit({ content: "Amistoso expirado.", embeds: [], components: [] }).catch(() => undefined);
}

export default class extends Command {
    constructor() {
        super("amistoso", "Jogue um amistoso contra uma pessoa ou equipe automática.");
    }

    buildCommand() {
        this.guildOnly()
            .addIntegerOption((op) =>
                op
                    .setName("constante")
                    .setDescription("Força dos NPCs (0 a 5)")
                    .setMinValue(0)
                    .setMaxValue(NPC_CONST_MAX)
                    .setRequired(true),
            )
            .addUserOption((op) =>
                op.setName("desafiado").setDescription("Capitão de Fora; deixe vazio para enfrentar a equipe automática"),
            );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const opponent = interaction.options.getUser("desafiado");
        const npcConst = interaction.options.getInteger("constante", true);
        if (opponent && (opponent.bot || opponent.id === interaction.user.id))
            return replyError(interaction, "Desafie outra pessoa (não um bot nem você mesmo).");
        if (!(await getSheet(client, interaction.user.id))) return replyError(interaction, "Crie sua ficha no menu de `/ficha`.");
        if (opponent && !(await getSheet(client, opponent.id))) return replyError(interaction, `<@${opponent.id}> não tem ficha RP.`);
        if (await busyElsewhere(client, interaction.user.id)) return replyError(interaction, "Você já está em outro amistoso ou partida.");
        if (opponent && (await busyElsewhere(client, opponent.id)))
            return replyError(interaction, `<@${opponent.id}> já está em outro amistoso ou partida.`);

        let row = await createStreetMatch(client, {
            uuid: randomUUID(),
            challengerId: interaction.user.id,
            challengedId: opponent?.id ?? null,
            homeCaptain: interaction.user.id,
            homePlayers: [interaction.user.id],
            npcConst,
            channelId: interaction.channelId,
        });
        row = await client.prisma.dreemyrp_street_matches.update({
            where: { uuid: row.uuid },
            data: {
                ...(opponent ? {} : { awayCaptain: "npc:away" }),
                state: lobbyJson({
                    guildId: interaction.guildId!,
                    ready: { home: false, away: !opponent },
                    invited: {},
                    ...(opponent ? {} : { opponentMode: "npc" }),
                }),
            },
        });
        const response = await interaction.reply({
            content: opponent
                ? `${opponent}`
                : "Monte seu time e marque Pronto (Casa). O adversário será controlado automaticamente pelo bot.",
            embeds: [opponent ? challengeEmbed(row) : lobbyEmbed(row)],
            components: opponent ? [challengeButtons(row.uuid)] : [lobbyButtons(row.uuid), narrationButtons(row.uuid)],
            allowedMentions: { users: opponent ? [opponent.id] : [] },
            withResponse: true,
        });
        const messageId = response.resource?.message?.id ?? null;
        await client.prisma.dreemyrp_street_matches.update({ where: { uuid: row.uuid }, data: { messageId } });
        setTimeout(() => void expireLobby(client, row.uuid), STREET_LOBBY_MS).unref?.();
    }
}

async function ephemeral(interaction: ButtonInteraction | UserSelectMenuInteraction, content: string): Promise<boolean> {
    if (interaction.replied || interaction.deferred) await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    else await interaction.reply({ content, flags: MessageFlags.Ephemeral });
    return true;
}

async function loadLobby(
    client: DreemyClient,
    interaction: ButtonInteraction | UserSelectMenuInteraction,
    uuid: string,
): Promise<StreetMatchRow | null> {
    const row = await streetMatchById(client, uuid);
    if (!row || row.status !== "lobby") {
        await ephemeral(interaction, "Este amistoso não está mais aberto.");
        return null;
    }
    if (!(await streetInGuild(client, row, interaction.guildId))) {
        await ephemeral(interaction, "Este amistoso pertence a outro servidor.");
        return null;
    }
    if (lobbyExpired(row)) {
        await expireLobby(client, uuid);
        await ephemeral(interaction, "Este amistoso expirou.");
        return null;
    }
    return row;
}

function captainOf(row: StreetMatchRow, side: StreetSide): string | null {
    return side === "home" ? row.homeCaptain : row.awayCaptain;
}

async function onChallenge(client: DreemyClient, interaction: ButtonInteraction, uuid: string, accept: boolean): Promise<boolean> {
    const row = await loadLobby(client, interaction, uuid);
    if (!row) return true;
    if (interaction.user.id !== row.challengedId) return ephemeral(interaction, "Só o desafiado pode responder.");
    if (row.awayCaptain) return ephemeral(interaction, "O desafio já foi aceito.");
    if (!accept) {
        await mutateStreetMatch(client, uuid, "lobby", () => ({ status: "cancelled" }));
        await interaction.update({ content: `<@${interaction.user.id}> recusou o desafio.`, embeds: [], components: [] });
        return true;
    }
    if (await busyElsewhere(client, interaction.user.id, uuid)) return ephemeral(interaction, "Você já está em outro amistoso ou partida.");
    const result = await mutateStreetMatch(client, uuid, "lobby", (current) => {
        if (current.awayCaptain) return "O desafio já foi aceito.";
        return {
            awayCaptain: interaction.user.id,
            awayPlayers: [interaction.user.id],
            state: lobbyJson({ ...lobbyState(current), ready: { home: false, away: false }, invited: {} }),
        };
    });
    if (!result.ok) return ephemeral(interaction, result.error);
    await interaction.update({ content: "", embeds: [lobbyEmbed(result.row)], components: [lobbyButtons(uuid), narrationButtons(uuid)] });
    return true;
}

async function onInvite(client: DreemyClient, interaction: ButtonInteraction, uuid: string, side: StreetSide): Promise<boolean> {
    const row = await loadLobby(client, interaction, uuid);
    if (!row) return true;
    if (captainOf(row, side) !== interaction.user.id)
        return ephemeral(interaction, `Só o capitão da ${SIDE_LABEL[side]} convida para esse lado.`);
    const select = new UserSelectMenuBuilder()
        .setCustomId(`street:pick:${uuid}:${side}`)
        .setPlaceholder("Escolha quem convidar")
        .setMinValues(1)
        .setMaxValues(1);
    await interaction.reply({
        content: `Convidar para a ${SIDE_LABEL[side]}:`,
        components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(select)],
        flags: MessageFlags.Ephemeral,
    });
    return true;
}

async function onPick(client: DreemyClient, interaction: UserSelectMenuInteraction, uuid: string, side: StreetSide): Promise<boolean> {
    const row = await loadLobby(client, interaction, uuid);
    if (!row) return true;
    if (captainOf(row, side) !== interaction.user.id) return ephemeral(interaction, "Só o capitão deste lado convida.");
    const user = interaction.users.first();
    if (!user || user.bot) return ephemeral(interaction, "Escolha uma pessoa, não um bot.");
    if (!(await getSheet(client, user.id))) return ephemeral(interaction, `<@${user.id}> não tem ficha RP.`);
    if (await busyElsewhere(client, user.id)) return ephemeral(interaction, `<@${user.id}> já está neste ou em outro amistoso/partida.`);
    const result = await mutateStreetMatch(client, uuid, "lobby", (current) => {
        const state = lobbyState(current);
        if (playersForSide(current, side).length + invitedFor(state, side).length >= STREET_SIDE_MAX)
            return `A ${SIDE_LABEL[side]} já tem ${STREET_SIDE_MAX} vagas ocupadas ou convidadas.`;
        return lobbyJsonPatch({
            ...state,
            ready: { home: false, away: state.opponentMode === "npc" },
            invited: { ...state.invited, [user.id]: side },
        });
    });
    if (!result.ok) return ephemeral(interaction, result.error);
    await interaction.update({ content: `Convite enviado para <@${user.id}>.`, components: [] });
    if (interaction.channel?.isSendable()) {
        await interaction.channel.send({
            content: `${user}, <@${interaction.user.id}> te convidou para a **${SIDE_LABEL[side]}** no amistoso.`,
            components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder().setCustomId(`street:join:${uuid}`).setLabel("Aceitar").setStyle(ButtonStyle.Success),
                    new ButtonBuilder().setCustomId(`street:decline:${uuid}`).setLabel("Recusar").setStyle(ButtonStyle.Danger),
                ),
            ],
            allowedMentions: { users: [user.id] },
        });
    }
    await refreshLobbyMessage(client, result.row);
    return true;
}

function lobbyJsonPatch(state: StreetLobbyState): Prisma.dreemyrp_street_matchesUpdateManyMutationInput {
    return { state: lobbyJson(state) };
}

async function onInviteAnswer(client: DreemyClient, interaction: ButtonInteraction, uuid: string, accept: boolean): Promise<boolean> {
    const row = await loadLobby(client, interaction, uuid);
    if (!row) return true;
    const side = lobbyState(row).invited[interaction.user.id];
    if (!side) return ephemeral(interaction, "Este convite não é seu ou já foi respondido.");
    if (accept && (await busyElsewhere(client, interaction.user.id, uuid)))
        return ephemeral(interaction, "Você já está em outro amistoso ou partida.");
    const result = await mutateStreetMatch(client, uuid, "lobby", (current) => {
        const state = lobbyState(current);
        const invitedSide = state.invited[interaction.user.id];
        if (!invitedSide) return "Este convite já foi respondido.";
        if (
            accept &&
            Object.entries(state.narration?.assignments ?? {}).some(
                ([id, owner]) => owner === interaction.user.id && npcSide(id) !== invitedSide,
            )
        )
            return "Você narra o adversário. Peça ao capitão para transferir seus NPCs antes de entrar neste time.";
        const invited = { ...state.invited };
        delete invited[interaction.user.id];
        const nextState = lobbyJson({ ...state, ready: { home: false, away: state.opponentMode === "npc" }, invited });
        if (!accept) return { state: nextState };
        const players = playersForSide(current, invitedSide);
        if (players.length >= STREET_SIDE_MAX) return `A ${SIDE_LABEL[invitedSide]} já está cheia.`;
        const joined = [...players, interaction.user.id];
        return invitedSide === "home" ? { homePlayers: joined, state: nextState } : { awayPlayers: joined, state: nextState };
    });
    if (!result.ok) return ephemeral(interaction, result.error);
    await interaction.update({
        content: accept ? `<@${interaction.user.id}> entrou na **${SIDE_LABEL[side]}**.` : `<@${interaction.user.id}> recusou o convite.`,
        components: [],
        allowedMentions: { parse: [] },
    });
    await refreshLobbyMessage(client, result.row);
    return true;
}

async function onReady(client: DreemyClient, interaction: ButtonInteraction, uuid: string, side: StreetSide): Promise<boolean> {
    const row = await loadLobby(client, interaction, uuid);
    if (!row) return true;
    if (captainOf(row, side) !== interaction.user.id) return ephemeral(interaction, `Só o capitão da ${SIDE_LABEL[side]} marca pronto.`);
    const sheets = (await Promise.all([...row.homePlayers, ...row.awayPlayers].map((id) => loadSheetView(client, id)))).filter(
        (s) => s !== null,
    );
    const result = await mutateStreetMatch(client, uuid, "lobby", (current) => {
        if (!current.awayCaptain) return "O desafio ainda não foi aceito.";
        const state = lobbyState(current);
        const ready = { ...state.ready, [side]: true };
        if (!ready.home || !ready.away) return lobbyJsonPatch({ ...state, ready });
        if (!state.opponentMode && current.homePlayers.length + current.awayPlayers.length < 2)
            return "São necessários pelo menos 2 jogadores.";
        const kickoff = streetKickoffState(
            uuid,
            current.homeCaptain,
            current.awayCaptain,
            current.homePlayers,
            current.awayPlayers,
            current.npcConst,
        );
        kickoff.guildId = interaction.guildId!;
        kickoff.playerSheets = Object.fromEntries(sheets.map((s) => [s.discordId, s]));
        kickoff.narration = state.narration ?? newNarration(current.homePlayers, current.awayPlayers);
        return { status: "live", state: withStreetBots(kickoff, sheets) as unknown as Prisma.InputJsonValue };
    });
    if (!result.ok) return ephemeral(interaction, result.error);
    if (result.row.status === "live") {
        const everyone = [...result.row.homePlayers, ...result.row.awayPlayers];
        await interaction.update({
            content: everyone.map((id) => `<@${id}>`).join(" "),
            embeds: [liveEmbed(result.row)],
            components: [narrationButtons(uuid)],
            allowedMentions: { users: everyone },
        });
        return true;
    }
    await interaction.update({ embeds: [lobbyEmbed(result.row)], components: [lobbyButtons(uuid), narrationButtons(uuid)] });
    return true;
}

async function onRollover(client: DreemyClient, interaction: ButtonInteraction): Promise<boolean> {
    await interaction.deferUpdate();
    const result = await resolvePending(client, rolloverUuid(interaction.customId), interaction.user.id, "desarme");
    if (!result.ok) return ephemeral(interaction, result.error);
    await interaction.editReply({
        content: "",
        attachments: [],
        ...rpActionMessage(result.text),
        components: [],
        allowedMentions: { parse: [] },
    });
    return true;
}

async function onDefense(client: DreemyClient, interaction: ButtonInteraction, uuid: string, kind: StreetDefenseKind): Promise<boolean> {
    return announceStreetDefenseRoll(client, interaction, uuid, kind);
}

function parseSide(value: string | undefined): StreetSide | null {
    return value === "home" || value === "away" ? value : null;
}

function parseDefenseKind(value: string | undefined): StreetDefenseKind | null {
    return value === "bloqueio" ? "desarme" : value === "desarme" || value === "carrinho" || value === "ignorar" ? value : null;
}

/** Routes every `street:*` component; returns false when the interaction is not ours. */
export async function handleStreetComponent(client: DreemyClient, interaction: Interaction): Promise<boolean> {
    if (!interaction.isButton() && !interaction.isUserSelectMenu()) return false;
    if (!interaction.customId.startsWith("street:")) return false;
    const matchId = isRolloverId(interaction.customId) ? rolloverUuid(interaction.customId) : interaction.customId.split(":")[2];
    const match = matchId ? await streetMatchById(client, matchId) : null;
    if (!match || !(await streetInGuild(client, match, interaction.guildId)))
        return ephemeral(interaction, "Partida de outro servidor ou indisponível.");
    if (interaction.isButton() && isRolloverId(interaction.customId)) return onRollover(client, interaction);
    const [, kind, uuid, rawSide] = interaction.customId.split(":");
    if (interaction.isButton() && kind === "defend") {
        const defenseKind = parseDefenseKind(rawSide);
        return defenseKind ? onDefense(client, interaction, uuid, defenseKind) : false;
    }
    const side = parseSide(rawSide);
    if (!uuid) return false;
    if (interaction.isUserSelectMenu()) return kind === "pick" && side ? onPick(client, interaction, uuid, side) : false;
    if (kind === "accept" || kind === "reject") return onChallenge(client, interaction, uuid, kind === "accept");
    if (kind === "join" || kind === "decline") return onInviteAnswer(client, interaction, uuid, kind === "join");
    if (kind === "invite" && side) return onInvite(client, interaction, uuid, side);
    if (kind === "ready" && side) return onReady(client, interaction, uuid, side);
    return false;
}
