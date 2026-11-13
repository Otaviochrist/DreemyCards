import { withStreetBots } from "./streetRoster";
import { loadSheetView } from "./play";
import type { SheetView } from "./types";
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    StringSelectMenuBuilder,
    UserSelectMenuBuilder,
    type Interaction,
} from "discord.js";
import type { Prisma } from "@prisma/client";
import type DreemyClient from "../client";
import { isAdminInteraction, isUserBlacklisted } from "../security/authorization";
import { acceptNarrator, characterLabel, invitationNpcs, inviteNarrator, newNarration, replacePendingController } from "./narration";
import { lobbyExpired, mutateStreetMatch, streetMatchById, type StreetMatchRow } from "./streetMatch";
import { readStreetRecord } from "./stateJson";
import type { NarrationState, StreetMatchState, StreetSide } from "./types";
import { userErrorText } from "../functions/userError";

export const NARRATION_PREFIX = "rp:narrate:";
export function narrationButtons(uuid: string) {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...(["home", "away"] as const).map((side) =>
            new ButtonBuilder()
                .setCustomId(`${NARRATION_PREFIX}open:${uuid}:${side}`)
                .setLabel(`Narradores · ${side === "home" ? "Casa" : "Fora"}`)
                .setStyle(ButtonStyle.Secondary),
        ),
    );
}
function npcIds(row: StreetMatchRow, side: StreetSide): string[] {
    const state = readStreetRecord(row.state, `street:${row.uuid}`);
    return (
        state?.npcRosters?.[side]?.map((s) => s.discordId) ??
        Array.from(
            { length: Math.max(0, 7 - (side === "home" ? row.homePlayers : row.awayPlayers).length) },
            (_, index) => `npc:${side}:${index}`,
        )
    );
}
function getNarration(row: StreetMatchRow): NarrationState {
    return readStreetRecord(row.state, `street:${row.uuid}`)?.narration ?? newNarration(row.homePlayers, row.awayPlayers);
}
function patch(row: StreetMatchRow, narration: NarrationState, sheets: SheetView[]) {
    let state: object = { ...(readStreetRecord(row.state, `street:${row.uuid}`) ?? {}), narration };
    if (row.status === "live") state = replacePendingController(withStreetBots(state as StreetMatchState, sheets));
    return { state: state as unknown as Prisma.InputJsonValue };
}
export async function handleNarration(client: DreemyClient, i: Interaction): Promise<boolean> {
    if (!(i.isButton() || i.isStringSelectMenu() || i.isUserSelectMenu()) || !i.customId.startsWith(NARRATION_PREFIX)) return false;
    try {
        if (await isUserBlacklisted(client, i.user.id)) throw new Error("Você não pode usar este painel.");
        const [op, uuid, sideValue, indexValue] = i.customId.slice(NARRATION_PREFIX.length).split(":");
        const row = await streetMatchById(client, uuid);
        if (!row || !["lobby", "live"].includes(row.status) || lobbyExpired(row)) throw new Error("Partida indisponível.");
        const state = readStreetRecord(row.state, `street:${row.uuid}`);
        if (state?.phase === "ended") throw new Error("Esta partida já foi encerrada.");
        const sheets = state?.competition
            ? Object.values(state.competition.sheets)
            : (await Promise.all([...row.homePlayers, ...row.awayPlayers].map((id) => loadSheetView(client, id)))).filter(
                  (s): s is SheetView => s !== null,
              );
        if (state?.competition && state.competition.guildId !== i.guildId) throw new Error("Partida de outro servidor.");
        const channel = row.channelId ? await client.channels.fetch(row.channelId).catch(() => null) : null;
        if (!i.guildId || !channel || !("guildId" in channel) || channel.guildId !== i.guildId)
            throw new Error("Use o painel no servidor da partida.");
        if (op === "accept") {
            await i.deferReply({ flags: MessageFlags.Ephemeral });
            const result = await mutateStreetMatch(client, uuid, row.status as "lobby" | "live", (current) => {
                const n = getNarration(current);
                const invitation = n.invitations[sideValue];
                if (!invitation) return "Convite indisponível.";
                const side = invitation.npcId.split(":")[1] as StreetSide;
                const opponents = side === "home" ? current.awayPlayers : current.homePlayers;
                if (opponents.includes(i.user.id)) return "Um jogador adversário não pode narrar este time.";
                const roster = npcIds(current, side);
                if (!invitationNpcs(invitation).every((id) => roster.includes(id))) return "Um dos NPCs não ocupa mais uma vaga no time.";
                try {
                    return patch(current, acceptNarrator(n, sideValue, i.user.id), sheets);
                } catch (error) {
                    return (error as Error).message;
                }
            });
            if (result.ok) (await import("./rollFlow")).discardMatchRolls(uuid);
            await i.editReply({
                content: result.ok ? "Convite aceito. Você já pode usar estes NPCs nos comandos de bola." : result.error,
            });
            return true;
        }
        if (sideValue !== "home" && sideValue !== "away") throw new Error("Time inválido.");
        const side: StreetSide = sideValue;
        const captain = side === "home" ? row.homeCaptain : row.awayCaptain;
        if (captain !== i.user.id && !isAdminInteraction(i))
            throw new Error("Apenas o capitão deste time ou um administrador do bot pode atribuir narradores.");
        const n = getNarration(row);
        if (n.modes[side] !== "manual") throw new Error("O adversário deste PvE é controlado automaticamente pelo bot.");
        if (op === "open") {
            const ids = npcIds(row, side);
            if (!ids.length) throw new Error("Este time não possui NPCs.");
            await i.reply({
                flags: MessageFlags.Ephemeral,
                content:
                    "Marque um ou mais NPCs. O narrador atual permanece até o novo convidado aceitar.\n" +
                    ids
                        .map((id) => `${characterLabel(id)}: ${n.assignments[id] ? `<@${n.assignments[id]}>` : "aguarda narrador"}`)
                        .join("\n"),
                components: [
                    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                        new StringSelectMenuBuilder()
                            .setCustomId(`${NARRATION_PREFIX}npc:${uuid}:${side}`)
                            .setPlaceholder("NPCs que serão narrados")
                            .setMinValues(1)
                            .setMaxValues(ids.length)
                            .addOptions(ids.map((id) => ({ label: characterLabel(id), value: id.split(":")[2] }))),
                    ),
                ],
            });
            return true;
        }
        const index = i.isStringSelectMenu() ? i.values.join(",") : (indexValue ?? "");
        const selected = [...new Set(index.split(",").filter(Boolean))].map((value) => `npc:${side}:${value}`);
        const roster = npcIds(row, side);
        if (!selected.length || !selected.every((id) => roster.includes(id))) throw new Error("NPC inválido.");
        const labels = selected.map(characterLabel).join(", ");
        if (op === "npc" && i.isStringSelectMenu()) {
            await i.update({
                content: `Escolha quem receberá o convite para ${labels}. Pode ser um companheiro ou convidado externo.`,
                components: [
                    new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
                        new UserSelectMenuBuilder()
                            .setCustomId(`${NARRATION_PREFIX}invite:${uuid}:${side}:${index}`)
                            .setPlaceholder("Convidar narrador")
                            .setMaxValues(1),
                    ),
                    new ActionRowBuilder<ButtonBuilder>().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`${NARRATION_PREFIX}revoke:${uuid}:${side}:${index}`)
                            .setLabel("Remover narrador e aguardar substituição")
                            .setStyle(ButtonStyle.Danger),
                    ),
                ],
            });
            return true;
        }
        if (op !== "invite" && op !== "revoke") throw new Error("Ação inválida.");
        await i.deferUpdate();
        let token = "";
        const user = i.isUserSelectMenu() ? i.users.first() : null;
        if (op === "invite" && (!user || user.bot)) throw new Error("Escolha uma pessoa para narrar.");
        if (user && (await isUserBlacklisted(client, user.id))) throw new Error("Este usuário não pode narrar.");
        const saved = await mutateStreetMatch(client, uuid, row.status as "lobby" | "live", (current) => {
            if (!isAdminInteraction(i) && (side === "home" ? current.homeCaptain : current.awayCaptain) !== i.user.id)
                return "O capitão mudou. Abra o painel novamente.";
            const currentRoster = npcIds(current, side);
            if (!selected.every((id) => currentRoster.includes(id))) return "Um dos NPCs não existe mais.";
            const previous = getNarration(current);
            if (op === "revoke") {
                const assignments = { ...previous.assignments };
                for (const id of selected) delete assignments[id];
                const invitations = Object.fromEntries(
                    Object.entries(previous.invitations).filter(([, v]) => !invitationNpcs(v).some((id) => selected.includes(id))),
                );
                return patch(current, { ...previous, assignments, invitations, revision: previous.revision + 1 }, sheets);
            }
            const opponents = side === "home" ? current.awayPlayers : current.homePlayers;
            if (opponents.includes(user!.id)) return "Não é possível convidar um jogador adversário.";
            const invited = inviteNarrator(previous, selected, user!.id, i.user.id);
            token = invited.token;
            return patch(current, invited.state, sheets);
        });
        if (!saved.ok) throw new Error(saved.error);
        (await import("./rollFlow")).discardMatchRolls(uuid);
        if (op === "invite" && channel.isSendable()) {
            await channel.send({
                content: `<@${user!.id}>, aceite narrar **${labels}**. Convite válido por 10 minutos.`,
                components: [
                    new ActionRowBuilder<ButtonBuilder>().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`${NARRATION_PREFIX}accept:${uuid}:${token}`)
                            .setLabel("Aceitar narração")
                            .setStyle(ButtonStyle.Success),
                    ),
                ],
                allowedMentions: { users: [user!.id] },
            });
        }
        await i.editReply({
            content:
                op === "invite" ? "Convite enviado. A troca só ocorre após o aceite." : "Narrador removido. O NPC aguarda substituição.",
            components: [],
        });
    } catch (error) {
        const content = userErrorText(error, "narração", "Não foi possível configurar os narradores.");
        if (i.deferred || i.replied) await i.editReply({ content, components: [] });
        else await i.reply({ content, flags: MessageFlags.Ephemeral });
    }
    return true;
}
