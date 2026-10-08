import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type ChatInputCommandInteraction } from "discord.js";
import type { Prisma as Db } from "@prisma/client";
import type DreemyClient from "../client";
import { replyError } from "../ui/theme";
import { loadSheetView } from "./play";
import { mutateStreetMatch, rawStreetId, sideOf, streetMatchById, streetStateOf, type StreetMatchRow } from "./streetMatch";
import {
    clearPending,
    engineLine,
    fromSideView,
    oppositionAttr,
    pendingAge,
    resolveStreetPending,
    runStreetAction,
    sideInPossession,
    streetCanRepeatRotation,
    STREET_AUTO_MS,
    STREET_REACTION_MS,
    streetDefenderFor,
    streetText,
    toSideView,
    withPending,
    type StreetDefenseKind,
} from "./streetEngine";
import type { SheetView, StreetAction, StreetMatchState } from "./types";

const ROLLOVER_PREFIX = "street:rollover:";
const timers = new Map<string, NodeJS.Timeout[]>();

const ACTION_LABEL: Record<StreetAction["kind"], string> = {
    pass: "um passe",
    run: "uma arrancada",
    control: "dominar",
    dribble: "um drible",
    shot: "um chute",
    header: "um cabeceio",
    setPiece: "uma bola parada",
};

function defenseButtons(uuid: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`street:defend:${uuid}:desarme`).setLabel("Desarme").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`street:defend:${uuid}:bloqueio`).setLabel("Bloqueio").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`street:defend:${uuid}:carrinho`).setLabel("Carrinho").setStyle(ButtonStyle.Danger),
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
        .send({ content, components: withRollover ? [rolloverButton(row.uuid)] : [], allowedMentions: { parse: ["users"] } })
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
    const auto = setTimeout(() => void autoResolve(client, uuid), Math.max(0, STREET_REACTION_MS + STREET_AUTO_MS - age));
    offer.unref?.();
    auto.unref?.();
    timers.set(uuid, [offer, auto]);
}

async function offerRollover(client: DreemyClient, uuid: string): Promise<void> {
    const result = await mutateStreetMatch(client, uuid, "live", (row) => {
        const state = streetStateOf(row);
        if (!state?.pendingControllerId || state.rolloverOffered) return "skip";
        return statePatch({ ...state, rolloverOffered: true });
    });
    if (!result.ok) return;
    const state = streetStateOf(result.row);
    if (!state?.pendingControllerId || state.pendingSide === null) return;
    const team = (state.pendingSide === "home" ? state.homePlayers : state.awayPlayers).filter((id) => id !== state.pendingControllerId);
    const mentions = team.map((id) => `<@${id}>`).join(" ");
    await postToMatch(
        client,
        result.row,
        `<@${state.pendingControllerId}> não reagiu em 3 min. ${mentions || "Companheiros"}: alguém pode rolar no lugar. Em ${STREET_AUTO_MS / 60_000} min o bot rola automático.`,
        team.length > 0,
    );
}

async function autoResolve(client: DreemyClient, uuid: string): Promise<void> {
    const row = await streetMatchById(client, uuid);
    const state = row ? streetStateOf(row) : null;
    if (!row || !state?.pendingControllerId) return;
    const text = await resolvePending(client, uuid, state.pendingControllerId, "desarme", true);
    if (text.ok) await postToMatch(client, row, `Rolagem automática.\n${text.text}`);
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
    const team = state.pendingSide === "home" ? state.homePlayers : state.awayPlayers;
    if (!team.includes(rollerId)) return { ok: false, error: "Você não está no time que defende este lance." };
    if (!auto && rollerId !== state.pendingControllerId && pendingAge(state) < STREET_REACTION_MS) {
        return { ok: false, error: `Este lance é de <@${state.pendingControllerId}>. Companheiros podem rolar após 3 min.` };
    }
    const [attacker, roller] = await sheetsOf(client, [state.pendingAction.actorId, rollerId]);
    if (!attacker || !roller) return { ok: false, error: "Ficha não encontrada para resolver o lance." };
    const expected = { actorId: state.pendingAction.actorId, since: state.pendingSince };
    let text = "";
    const saved = await mutateStreetMatch(client, uuid, "live", (current) => {
        const latest = streetStateOf(current);
        if (!latest?.pendingAction || latest.pendingAction.actorId !== expected.actorId || latest.pendingSince !== expected.since) {
            return "Este lance já foi resolvido.";
        }
        const result = resolveStreetPending(latest, attacker, roller, kind);
        if (!result.ok) return result.error;
        text = result.text;
        return statePatch(result.state);
    });
    if (!saved.ok) return saved;
    clearTimers(uuid);
    return { ok: true, text };
}

async function settleIfOverdue(client: DreemyClient, row: StreetMatchRow): Promise<void> {
    const state = streetStateOf(row);
    if (!state?.pendingControllerId) return;
    if (pendingAge(state) >= STREET_REACTION_MS + STREET_AUTO_MS) await autoResolve(client, row.uuid);
    else if (!timers.has(row.uuid)) scheduleTimers(client, row.uuid, state);
}

export async function streetAct(
    client: DreemyClient,
    interaction: ChatInputCommandInteraction,
    liveId: string,
    action: StreetAction,
): Promise<unknown> {
    const fail = (error: string) => replyError(interaction, error);
    const uuid = rawStreetId(liveId);
    const before = await streetMatchById(client, uuid);
    if (!before) return fail("Amistoso não encontrado.");
    await settleIfOverdue(client, before);
    const row = await streetMatchById(client, uuid);
    const state = row ? streetStateOf(row) : null;
    if (!row || !state || row.status !== "live") return fail("O amistoso não está ao vivo.");
    if (state.pendingControllerId) return fail(`Aguardando a defesa de <@${state.pendingControllerId}>.`);
    const side = sideOf(state, interaction.user.id);
    if (!side) return fail("Você não está neste amistoso.");
    if (side !== sideInPossession(state)) return fail("A bola está com o outro time.");
    const sheets = await sheetsOf(client, [...state.homePlayers, ...state.awayPlayers]);
    const sheet = sheets.find((entry) => entry.discordId === interaction.user.id);
    if (!sheet) return fail("Crie sua ficha no menu de `/ficha`.");

    const view = toSideView(state, side);
    const actionView = streetCanRepeatRotation(state, side) ? { ...view, lastActorKey: null } : view;
    const check = runStreetAction(actionView, sheet, action, () => 0.5);
    if (!check.ok) return fail(check.error);

    const attr = oppositionAttr(action);
    const defender = attr ? streetDefenderFor(state, sheets, attr) : null;
    if (defender) {
        const saved = await mutateStreetMatch(client, uuid, "live", (current) => {
            const latest = streetStateOf(current);
            if (!latest || latest.pendingControllerId) return "Outro lance já está aguardando defesa.";
            return statePatch(withPending(latest, defender, interaction.user.id, action));
        });
        if (!saved.ok) return fail(saved.error);
        const pendingState = streetStateOf(saved.row);
        if (pendingState) scheduleTimers(client, uuid, pendingState);
        return interaction.reply({
            content:
                `<@${defender.sheet.discordId}>, <@${interaction.user.id}> tenta ${ACTION_LABEL[action.kind]}. ` +
                "Escolha a defesa em até 3 min. Depois disso, um companheiro poderá rolar no seu lugar.",
            components: [defenseButtons(uuid)],
            allowedMentions: { users: [defender.sheet.discordId] },
        });
    }

    let text = "";
    const saved = await mutateStreetMatch(client, uuid, "live", (current) => {
        const latest = streetStateOf(current);
        if (!latest || latest.pendingControllerId) return "Outro lance já está aguardando defesa.";
        const latestView = toSideView(latest, side);
        const actionState = streetCanRepeatRotation(latest, side) ? { ...latestView, lastActorKey: null } : latestView;
        const result = runStreetAction(actionState, sheet, action);
        if (!result.ok) return result.error;
        const next = fromSideView(result.state, side, clearPending(latest));
        text = streetText(next, engineLine(result.text));
        return statePatch(next);
    });
    if (!saved.ok) return fail(saved.error);
    return interaction.reply({ content: text, allowedMentions: { parse: [] } });
}

export async function streetDefend(
    client: DreemyClient,
    interaction: ChatInputCommandInteraction,
    liveId: string,
    kind: StreetDefenseKind,
): Promise<unknown> {
    const uuid = rawStreetId(liveId);
    const row = await streetMatchById(client, uuid);
    if (row) await settleIfOverdue(client, row);
    const result = await resolvePending(client, uuid, interaction.user.id, kind);
    if (!result.ok) return replyError(interaction, result.error);
    return interaction.reply({ content: result.text, allowedMentions: { parse: [] } });
}
