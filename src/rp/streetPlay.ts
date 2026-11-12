import { randomUUID } from "node:crypto";
import { safeRpMentions } from "../security/rpMentions";
import { streetInGuild } from "./streetMatch";
import { characterSheet } from "./streetRoster";
import { actingId, selectedActor } from "./actorContext";
import { canControl, characterLabel, characterSide } from "./narration";
import { activeBots } from "./streetRoster";
import { isSentOff } from "./discipline";
import { activeHumans, withStreetBots, botById, botDefender } from "./streetRoster";
import { applyHeaderSave } from "./engine";
import { WO_MS, type RpAttr } from "../config/rp";
import { woIfStale } from "./matchState";
import { LINES } from "./templates";
import { currentActionSample, actionRandom } from "./rollRandom";
import { sampledActionTotal, rpActionMessage, formatRpAction } from "./actionUi";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type ChatInputCommandInteraction } from "discord.js";
import type { Prisma as Db } from "@prisma/client";
import type DreemyClient from "../client";
import { replyError } from "../ui/theme";
import { loadSheetView } from "./play";
import { mutateStreetMatch, rawStreetId, streetMatchById, streetStateOf, type StreetMatchRow } from "./streetMatch";
import {
    waitingForBotDelivery,
    clearPending,
    engineLine,
    fromSideView,
    oppositionAttr,
    otherSide,
    pendingAge,
    passingAction,
    resolveStreetPending,
    runStreetAction,
    sideInPossession,
    streetCanRepeatRotation,
    STREET_REACTION_MS,
    streetDefenderFor,
    streetDefenderForAction,
    keeperSaveAction,
    streetText,
    toSideView,
    withPending,
    type StreetDefenseKind,
} from "./streetEngine";
import type { SheetView, StreetAction, StreetMatchState } from "./types";

const ROLLOVER_PREFIX = "street:rollover:";
const timers = new Map<string, NodeJS.Timeout[]>();

export function defenseButtons(uuid: string, attr?: RpAttr, shot = false): ActionRowBuilder<ButtonBuilder> {
    if (attr === "cabeceio")
        return new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
                .setCustomId(`street:defend:${uuid}:desarme`)
                .setLabel("Preparar disputa de cabeceio")
                .setStyle(ButtonStyle.Primary),
        );
    if (attr === "defesaGk" || attr === "defesaPenalti" || attr === "defesaFalta")
        return new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder()
                .setCustomId(`street:defend:${uuid}:desarme`)
                .setLabel("🧤 Preparar defesa do goleiro")
                .setStyle(ButtonStyle.Primary),
        );
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...(shot
            ? [new ButtonBuilder().setCustomId(`street:defend:${uuid}:ignorar`).setLabel("Ignorar o lance").setStyle(ButtonStyle.Secondary)]
            : []),
        new ButtonBuilder().setCustomId(`street:defend:${uuid}:desarme`).setLabel("Preparar desarme").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`street:defend:${uuid}:carrinho`).setLabel("Preparar carrinho").setStyle(ButtonStyle.Danger),
    );
}

export function rolloverButton(uuid: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`${ROLLOVER_PREFIX}${uuid}`).setLabel("Rolar no lugar").setStyle(ButtonStyle.Secondary),
    );
}

export function isRolloverId(customId: string): boolean {
    return customId.startsWith(ROLLOVER_PREFIX);
}

export function rolloverUuid(customId: string): string {
    return customId.slice(ROLLOVER_PREFIX.length);
}

async function sheetsOf(client: DreemyClient, ids: string[]): Promise<SheetView[]> {
    const sheets = await Promise.all(ids.map((id) => loadSheetView(client, id)));
    return sheets.filter((sheet): sheet is SheetView => sheet !== null);
}

function statePatch(state: StreetMatchState): Db.dreemyrp_street_matchesUpdateManyMutationInput {
    return { state: state as unknown as Db.InputJsonValue, status: state.phase === "ended" ? "done" : "live" };
}

async function postToMatch(client: DreemyClient, row: StreetMatchRow, content: string, withRollover = false): Promise<void> {
    if (!row.channelId) return;
    const channel = await client.channels.fetch(row.channelId).catch(() => null);
    if (!channel?.isSendable()) return;
    await channel
        .send({
            ...rpActionMessage(content),
            components: withRollover ? [rolloverButton(row.uuid)] : [],
            allowedMentions: { parse: ["users"] },
        })
        .catch(() => undefined);
}

function clearTimers(uuid: string): void {
    for (const timer of timers.get(uuid) ?? []) clearTimeout(timer);
    timers.delete(uuid);
}

function scheduleTimers(client: DreemyClient, uuid: string, state: StreetMatchState): void {
    clearTimers(uuid);
    const age = pendingAge(state);
    const offer = setTimeout(() => void offerRollover(client, uuid), Math.max(0, STREET_REACTION_MS - age));
    offer.unref?.();
    timers.set(uuid, [offer]);
}

async function offerRollover(client: DreemyClient, uuid: string): Promise<void> {
    const result = await mutateStreetMatch(client, uuid, "live", (row) => {
        const state = streetStateOf(row);
        if (
            !state?.pendingControllerId ||
            waitingForBotDelivery(state) ||
            state.rolloverOffered ||
            state.pendingDefenderId?.startsWith("npc:")
        )
            return "skip";
        return statePatch({ ...state, rolloverOffered: true });
    });
    if (!result.ok) return;
    const state = streetStateOf(result.row);
    if (!state?.pendingControllerId || state.pendingSide === null) return;
    const team = activeHumans(state, state.pendingSide).filter((id) => id !== state.pendingControllerId);
    const mentions = team.map((id) => `<@${id}>`).join(" ");
    await postToMatch(
        client,
        result.row,
        `<@${state.pendingControllerId}> não reagiu em 3 min. ${mentions || "Companheiros"}: alguém pode rolar no lugar. O resultado continuará aguardando uma rolagem da defesa.`,
        team.length > 0,
    );
}

/**
 * Resolves the pending duel. `rollerId` rolls for the defending side; outside `auto` it must be the
 * defender, or a teammate once the reaction window passed.
 */
export async function resolvePending(
    client: DreemyClient,
    uuid: string,
    rollerId: string,
    kind: StreetDefenseKind,
    auto = false,
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
    const row = await streetMatchById(client, uuid);
    const state = row ? streetStateOf(row) : null;
    if (!state?.pendingAction || !state.pendingControllerId || state.pendingSide === null) {
        return { ok: false, error: "Não há lance aguardando defesa." };
    }
    if (waitingForBotDelivery(state))
        return { ok: false, error: "O anúncio deste lance ainda está sendo entregue. Aguarde a mensagem da defesa." };
    const characterId = actingId(rollerId);
    const npcDefense = state.pendingDefenderId?.startsWith("npc:") === true;
    const team = activeHumans(state, state.pendingSide);
    if (!npcDefense && characterId !== rollerId) return { ok: false, error: "Este lance aguarda a ficha humana indicada, não outro NPC." };
    if (npcDefense && (characterId !== state.pendingDefenderId || !canControl(state, rollerId, characterId)))
        return { ok: false, error: "Este NPC aguarda seu narrador ou substituição pelo capitão." };
    if (!npcDefense && !team.includes(rollerId)) return { ok: false, error: "Você não está no time que defende este lance." };
    if (!npcDefense && !auto && rollerId !== state.pendingControllerId && pendingAge(state) < STREET_REACTION_MS) {
        return { ok: false, error: `Este lance é de <@${state.pendingControllerId}>. Companheiros podem rolar após 3 min.` };
    }
    const { matchSheet } = await import("../competitions/live");
    const attacker =
        state.pendingAction.attacker ??
        characterSheet(state, state.pendingAction.actorId) ??
        botById(state, state.pendingAction.actorId) ??
        (state.competition ? matchSheet(state, state.pendingAction.actorId) : await loadSheetView(client, state.pendingAction.actorId));
    const roller =
        characterSheet(state, characterId) ??
        (state.competition ? matchSheet(state, characterId) : await loadSheetView(client, characterId));
    if (!attacker || !roller) return { ok: false, error: "Ficha não encontrada para resolver o lance." };
    const targetId = passingAction(state.pendingAction.action) ? state.pendingAction.action.targetId : undefined;
    const target =
        state.pendingAction.target ??
        (targetId
            ? (botById(state, targetId) ?? (state.competition ? matchSheet(state, targetId) : await loadSheetView(client, targetId)))
            : null);
    const allSheets = state.playerSheets
        ? Object.values(state.playerSheets)
        : state.competition
          ? Object.values(state.competition.sheets)
          : await sheetsOf(client, [...state.homePlayers, ...state.awayPlayers]);
    const keeper = streetDefenderFor(state, allSheets, "defesaGk");
    const expected = { actorId: state.pendingAction.actorId, since: state.pendingSince };
    let text = "";
    let outcome = "";
    const saved = await mutateStreetMatch(client, uuid, "live", (current) => {
        const latest = streetStateOf(current);
        if (!latest?.pendingAction || latest.pendingAction.actorId !== expected.actorId || latest.pendingSince !== expected.since) {
            return "Este lance já foi resolvido.";
        }
        if (npcDefense && !canControl(latest, rollerId, characterId)) return "O narrador mudou. Prepare a defesa novamente.";
        const result = resolveStreetPending(
            withStreetBots(latest, allSheets),
            attacker,
            roller,
            kind,
            actionRandom,
            Date.now(),
            target,
            keeper,
        );
        if (!result.ok) return result.error;
        outcome = engineLine(result.text);
        const defendingSide = latest.pendingSide!;
        const attr = oppositionAttr(latest.pendingAction.action) ?? "desarme";
        text =
            formatRpAction(
                { kind: "defense", defense: kind, attr },
                roller,
                toSideView(latest, defendingSide),
                toSideView(result.state, defendingSide),
                engineLine(result.text),
                {
                    scoreboard: streetText(result.state, "").trim(),
                    pendingId: result.state.pendingControllerId ?? undefined,
                    rolled:
                        currentActionSample() === undefined
                            ? undefined
                            : (sampledActionTotal(
                                  { kind: "defense", defense: kind, attr },
                                  roller,
                                  toSideView(latest, defendingSide),
                                  currentActionSample()!,
                              ) ?? undefined),
                },
            ) +
            `\n> ㅤ\n> *Lance adversário de ${attacker.discordId.startsWith("npc:") ? "NPC" : `<@${attacker.discordId}>`}. O resultado considera a ação e a defesa.*`;

        return statePatch(result.state);
    });
    if (!saved.ok) return saved;
    const source = state.pendingAction;
    if (source.messageId && source.channelId) {
        const channel = await client.channels.fetch(source.channelId).catch(() => null);
        if (channel && "messages" in channel) {
            const message = await channel.messages.fetch(source.messageId).catch(() => null);
            const after = streetStateOf(saved.row);
            if (message && after) {
                const attackingSide = state.pendingSide === "home" ? "away" : "home";
                const attackView = toSideView(state, attackingSide);
                const content = formatRpAction(source.action, attacker, attackView, toSideView(after, attackingSide), outcome, {
                    rolled:
                        source.attackSample === undefined
                            ? undefined
                            : (sampledActionTotal(source.action, attacker, attackView, source.attackSample) ?? undefined),
                    scoreboard: streetText(after, "").trim(),
                    pendingId: after.pendingControllerId ?? undefined,
                });
                // Atualiza a intenção original: resultado só após a oposição, sem aviso de espera obsoleto.
                await message
                    .edit({
                        content: "",
                        attachments: [],
                        ...rpActionMessage(content),
                        components: after.pendingAction
                            ? [
                                  defenseButtons(
                                      uuid,
                                      oppositionAttr(after.pendingAction.action) ?? undefined,
                                      after.pendingAction.action.kind === "shot",
                                  ),
                              ]
                            : [],
                    })
                    .catch(() => undefined);
            }
        }
    }
    const after = streetStateOf(saved.row);
    if (after?.pendingControllerId) scheduleTimers(client, uuid, after);
    else clearTimers(uuid);
    return { ok: true, text };
}

export async function settleIfOverdue(client: DreemyClient, row: StreetMatchRow): Promise<boolean> {
    const state = streetStateOf(row);
    if (!state) return false;
    const expired = woIfStale(state, Date.now(), WO_MS);
    if (row.status === "live" && !row.competitionFixtureId && !state.competition && expired.endedReason === "wo") {
        const deliveryId = randomUUID();
        const saved = await mutateStreetMatch(client, row.uuid, "live", (current) => {
            const latest = streetStateOf(current);
            if (!latest || current.competitionFixtureId || latest.competition) return "Partida indisponível para W.O. automático.";
            const now = Date.now();
            const ended = woIfStale(latest, now, WO_MS);
            if (ended.phase !== "ended" || ended.endedReason !== "wo") return "O jogo recebeu uma nova ação.";
            const next = clearPending({ ...latest, ...ended });
            if (next.botDelivery?.status === "pending") delete next.botDelivery;
            if (next.overview) next.overview = { ...next.overview, ready: !next.clubFixture };
            if (current.channelId)
                next.botDelivery = {
                    id: deliveryId,
                    kind: "wo",
                    text: streetText(next, LINES.wo()),
                    status: "pending",
                    createdAt: now,
                    attempts: 0,
                    nextAt: 0,
                };
            return statePatch(next);
        });
        if (!saved.ok) return false;
        clearTimers(row.uuid);
        if (streetStateOf(saved.row)?.botDelivery?.id === deliveryId) {
            const { publishBotDelivery } = await import("./botDelivery");
            await publishBotDelivery(client, row.uuid);
        }
        return true;
    }
    if (!state.pendingControllerId || waitingForBotDelivery(state)) return false;
    if (!timers.has(row.uuid) && !state.rolloverOffered) scheduleTimers(client, row.uuid, state);
    return false;
}

export async function streetAct(
    client: DreemyClient,
    interaction: ChatInputCommandInteraction,
    liveId: string,
    action: StreetAction,
): Promise<unknown> {
    if (!interaction.deferred && !interaction.replied) await interaction.deferReply();
    const fail = (error: string) => replyError(interaction, error);
    const uuid = rawStreetId(liveId);
    const before = await streetMatchById(client, uuid);
    if (!before) return fail("Amistoso não encontrado.");
    if (!(await streetInGuild(client, before, interaction.guildId))) return fail("Esta partida pertence a outro servidor.");
    await settleIfOverdue(client, before);
    const row = await streetMatchById(client, uuid);
    const state = row ? streetStateOf(row) : null;
    if (!row || !state || row.status !== "live") return fail("O amistoso não está ao vivo.");
    if (state.phase === "penalties") return fail("Disputa de pênaltis: use /competicao → Pênaltis.");
    if (state.pendingControllerId) return fail(`Aguardando a defesa de <@${state.pendingControllerId}>.`);
    const characterId = actingId(interaction.user.id);
    const chosen = selectedActor();
    if (
        chosen &&
        (chosen.matchId !== uuid ||
            chosen.revision !== (state.narration?.revision ?? 0) ||
            !canControl(state, interaction.user.id, characterId))
    )
        return fail("A atribuição mudou. Envie o comando novamente.");
    const side = characterSide(state, characterId);
    if (!side) return fail("Você não está neste amistoso.");
    if (isSentOff(state, characterId)) return fail("Você foi expulso e não pode atuar nesta partida.");
    if (side !== sideInPossession(state)) return fail("A bola está com o outro time.");
    const sheets = state.playerSheets
        ? Object.values(state.playerSheets)
        : state.competition
          ? Object.values(state.competition.sheets)
          : await sheetsOf(client, [...state.homePlayers, ...state.awayPlayers]);
    const rosterState = withStreetBots(state, sheets);
    const sheet = botById(rosterState, characterId) ?? sheets.find((entry) => entry.discordId === characterId);
    if (!sheet) return fail("Crie sua ficha no menu de `/ficha`.");
    if (state.ballHolder?.kind === "sheet" && state.ballHolder.sheetId !== sheet.id && !state.deadBall)
        return fail(`A bola está com ${characterLabel(state.ballHolder.controllerId)}. Aguarde o passe.`);
    const teammates = [...activeHumans(state, side), ...activeBots(rosterState, side).map((s) => s.discordId)];
    const targetId = passingAction(action)
        ? (selectedActor()?.targetId ?? action.targetId ?? teammates.find((id) => id !== characterId))
        : undefined;
    const target = targetId ? (botById(rosterState, targetId) ?? sheets.find((s) => s.discordId === targetId) ?? null) : null;
    if (
        passingAction(action) &&
        targetId &&
        (!target || !teammates.includes(targetId) || (teammates.length > 1 && targetId === characterId))
    )
        return fail("Escolha outro jogador escalado do mesmo time para receber.");
    if (passingAction(action) && targetId) action = { ...action, targetId };

    const view = toSideView(state, side);
    const transfer = passingAction(action) && target && target.discordId !== characterId;
    const actionView = streetCanRepeatRotation(state, side) || transfer ? { ...view, lastActorKey: null } : view;
    const check = runStreetAction(actionView, sheet, action, () => 0.5, null, false, target);
    if (!check.ok) return fail(check.error);

    const attr = oppositionAttr(action, state);
    const defender = streetDefenderForAction(rosterState, sheets, action);
    if (defender) {
        const attackSample = actionRandom();
        const actionMessage = await interaction.fetchReply();
        const saved = await mutateStreetMatch(client, uuid, "live", (current) => {
            if (current.updatedAt.getTime() !== row.updatedAt.getTime()) return "O jogo mudou. Confira o status e tente novamente.";
            const latest = streetStateOf(current);
            if (!latest || latest.pendingControllerId) return "Outro lance já está aguardando defesa.";
            const pending = withPending(withStreetBots(latest, sheets), defender, characterId, action, Date.now(), sheet, target);
            pending.pendingAction!.attackSample = attackSample;
            pending.pendingAction!.messageId = actionMessage.id;
            pending.pendingAction!.channelId = interaction.channelId ?? undefined;
            return statePatch(pending);
        });
        if (!saved.ok) return fail(saved.error);
        const pendingState = streetStateOf(saved.row);
        if (pendingState) scheduleTimers(client, uuid, pendingState);
        return interaction.editReply({
            content: "",
            attachments: [],
            ...rpActionMessage(
                formatRpAction(action, sheet, actionView, actionView, "", {
                    rolled: sampledActionTotal(action, sheet, actionView, attackSample) ?? undefined,
                    pendingId: defender.sheet.discordId,
                    scoreboard: streetText(pendingState ?? state, "").trim(),
                }),
            ),
            components: [defenseButtons(uuid, attr ?? undefined, action.kind === "shot")],
            allowedMentions: safeRpMentions(pendingState?.pendingControllerId ?? defender.sheet.discordId),
        });
    }

    let text = "";
    const saved = await mutateStreetMatch(client, uuid, "live", (current) => {
        if (current.updatedAt.getTime() !== row.updatedAt.getTime()) return "O jogo mudou. Confira o status e tente novamente.";
        const latest = streetStateOf(current);
        if (!latest || latest.pendingControllerId) return "Outro lance já está aguardando defesa.";
        const roster = withStreetBots(latest, sheets);
        const latestView = toSideView(roster, side);
        const actionState = streetCanRepeatRotation(latest, side) || transfer ? { ...latestView, lastActorKey: null } : latestView;
        let result = runStreetAction(
            actionState,
            sheet,
            action,
            actionRandom,
            botDefender(roster, otherSide(side), attr),
            false,
            target,
            action.kind === "header",
        );
        if (result.ok && result.headerShot !== undefined) {
            const keeper = streetDefenderFor(latest, sheets, "defesaGk");
            if (keeper) {
                const pending = withPending(
                    fromSideView(result.state, side, roster),
                    keeper,
                    sheet.discordId,
                    keeperSaveAction(result),
                    Date.now(),
                    sheet,
                );
                text = formatRpAction(action, sheet, actionState, actionState, engineLine(result.text), {
                    pendingId: keeper.sheet.discordId,
                    scoreboard: streetText(pending, "").trim(),
                });
                return statePatch(pending);
            }
            result = applyHeaderSave(
                result.state,
                sheet,
                result.headerShot,
                actionRandom,
                botDefender(roster, otherSide(side), "defesaGk"),
            );
        }
        if (!result.ok) return result.error;
        const next = fromSideView(result.state, side, clearPending(roster));
        text = formatRpAction(action, sheet, actionState, toSideView(next, side), engineLine(result.text), {
            scoreboard: streetText(next, "").trim(),
        });
        return statePatch(next);
    });
    if (!saved.ok) return fail(saved.error);
    const after = streetStateOf(saved.row);
    if (after?.pendingControllerId) {
        scheduleTimers(client, uuid, after);
        const msg = await interaction.fetchReply();
        await mutateStreetMatch(client, uuid, "live", (current) => {
            const latest = streetStateOf(current);
            if (!latest?.pendingAction || latest.pendingSince !== after.pendingSince) return "O lance mudou.";
            return statePatch({
                ...latest,
                pendingAction: { ...latest.pendingAction, messageId: msg.id, channelId: interaction.channelId ?? undefined },
            });
        });
    }
    return interaction.editReply({
        content: "",
        attachments: [],
        ...rpActionMessage(text),
        components: after?.pendingAction
            ? [defenseButtons(uuid, oppositionAttr(after.pendingAction.action) ?? undefined, after.pendingAction.action.kind === "shot")]
            : [],
        allowedMentions: safeRpMentions(after?.pendingControllerId),
    });
}

export async function streetDefend(
    client: DreemyClient,
    interaction: ChatInputCommandInteraction,
    liveId: string,
    kind: StreetDefenseKind,
): Promise<unknown> {
    if (!interaction.deferred && !interaction.replied) await interaction.deferReply();
    const uuid = rawStreetId(liveId);
    const row = await streetMatchById(client, uuid);
    if (!row || !(await streetInGuild(client, row, interaction.guildId)))
        return replyError(interaction, "Partida de outro servidor ou indisponível.");
    await settleIfOverdue(client, row);
    const result = await resolvePending(client, uuid, interaction.user.id, kind);
    if (!result.ok) return replyError(interaction, result.error);
    return interaction.editReply({
        content: "",
        attachments: [],
        ...rpActionMessage(result.text),
        components: [],
        allowedMentions: { parse: [] },
    });
}
