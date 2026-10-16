import { isSentOff } from "./discipline";
import { competitionError } from "../competitions/config";
import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    type ButtonInteraction,
    type ChatInputCommandInteraction,
} from "discord.js";
import { randomUUID } from "node:crypto";
import type DreemyClient from "../client";
import type Command from "../controllers/commandStructure";
import { isUserBlacklisted } from "../security/authorization";
import { actionFromInteraction, formatRpAction, rpActionMessage, type DisplayAction } from "./actionUi";
import { requireLive, loadSheetView } from "./play";
import { isRpTestId } from "./testSession";
import { isStreetLiveId, rawStreetId, sideOf, streetMatchById, streetStateOf } from "./streetMatch";
import {
    runStreetAction,
    streetCanRepeatRotation,
    oppositionAttr,
    pendingAge,
    STREET_REACTION_MS,
    streetText,
    toSideView,
    type StreetDefenseKind,
} from "./streetEngine";
import { resolvePending } from "./streetPlay";
import { withActionRoll } from "./rollRandom";
import { matchSheet } from "../competitions/live";
import type { MatchState, StreetMatchState } from "./types";

export const RP_ROLL_PREFIX = "rp:roll:";
type Queue = {
    actorId: string;
    guildId: string;
    liveId: string;
    expiresAt: number;
    before: string;
    source: ChatInputCommandInteraction | ButtonInteraction;
    run: (sample: number) => Promise<unknown>;
    busy: boolean;
};
const queues = new Map<string, Queue>();
function fingerprint(state: MatchState): string {
    return JSON.stringify({ ...state, rolloverOffered: undefined });
}
function prune() {
    for (const [key, q] of queues) if (q.expiresAt <= Date.now()) queues.delete(key);
}
function row(token: string) {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`${RP_ROLL_PREFIX}${token}`).setLabel("🎲 Rolar").setStyle(ButtonStyle.Primary),
    );
}
async function enqueue(q: Omit<Queue, "expiresAt" | "busy">, description: string) {
    prune();
    if ([...queues.values()].some((entry) => entry.liveId === q.liveId))
        throw new Error("Há um lance aguardando o botão Rolar nesta partida.");
    if (queues.size >= 500) throw new Error("Muitos lances aguardando rolagem. Tente novamente em instantes.");
    const token = randomUUID();
    queues.set(token, { ...q, expiresAt: Date.now() + 10 * 60_000, busy: false });
    try {
        await q.source.editReply({
            content: "",
            attachments: [],
            ...rpActionMessage(description),
            components: [row(token)],
            allowedMentions: { parse: [] },
        });
    } catch (error) {
        queues.delete(token);
        throw error;
    }
}
/** Anuncia a intenção sem executar o motor. A rolagem só nasce no botão. */
async function announceRpRollUnchecked(client: DreemyClient, i: ChatInputCommandInteraction, command: Command): Promise<boolean> {
    prune();
    let action = actionFromInteraction(i);
    if (!action || (action.kind === "setPiece" && (action.piece === "throwin" || action.piece === "corner"))) return false;
    await i.deferReply();
    const ctx = await requireLive(client, i);
    if ("error" in ctx) {
        await i.editReply({ attachments: [], ...rpActionMessage(`> *${ctx.error}*`) });
        return true;
    }
    let sheet = ctx.sheet,
        view = ctx.state;
    if (isStreetLiveId(ctx.liveId)) {
        const match = await streetMatchById(client, rawStreetId(ctx.liveId));
        const state = match ? streetStateOf(match) : null;
        if (!state) throw new Error("Partida não encontrada.");
        const side = sideOf(state, i.user.id);
        if (!side) throw new Error("Você não está escalado nesta partida.");
        view = toSideView(state, side);
        if (state.competition) sheet = matchSheet(state, i.user.id) ?? sheet;
        if (action.kind === "shootout") {
            if (state.phase !== "penalties" || state.competition?.fixtureId !== i.options.getString("jogo", true))
                throw new Error("Selecione o jogo da sua disputa de pênaltis.");
        } else if (action.kind === "defense") {
            if (!state.pendingAction || !state.pendingControllerId || !state.pendingSide)
                throw new Error("Não há oposição aguardando sua defesa.");
            if (state.pendingSide !== side || (state.pendingControllerId !== i.user.id && pendingAge(state) < STREET_REACTION_MS))
                throw new Error(`A defesa pertence a <@${state.pendingControllerId}>. Aguarde sua vez.`);
            action = { ...action, attr: oppositionAttr(state.pendingAction.action) ?? "desarme" };
        } else if (state.pendingAction && action.kind !== "gkOut")
            throw new Error(`Aguardando a oposição de <@${state.pendingControllerId}>. Resolva esse lance antes do próximo.`);
    }
    const display = action;
    if (display.kind !== "defense" && display.kind !== "shootout") {
        let target = null;
        if (display.kind === "pass") {
            const targetId = i.options.getUser("destino")?.id;
            if (targetId) target = await loadSheetView(client, targetId);
        }
        const validationView =
            isStreetLiveId(ctx.liveId) &&
            "homePlayers" in ctx.state &&
            (streetCanRepeatRotation(ctx.state as StreetMatchState, sideOf(ctx.state as StreetMatchState, i.user.id)!) || target)
                ? { ...view, lastActorKey: null }
                : view;
        const check = runStreetAction(validationView, sheet, display, () => 0.5, null, false, target);
        if (!check.ok) throw new Error(check.error);
    } else if (display.kind === "defense" && !isStreetLiveId(ctx.liveId) && view.possession !== "npc")
        throw new Error("O adversário não está com a bola.");
    await enqueue(
        {
            actorId: i.user.id,
            guildId: i.guildId!,
            liveId: ctx.liveId,
            before: fingerprint(ctx.state),
            source: i,
            run: (sample) =>
                withActionRoll(sample, display.kind === "defense" && !isStreetLiveId(ctx.liveId) ? 1 : 0, () =>
                    command.handleExecution(client, i),
                ),
        },
        formatRpAction(display, sheet, view, view, "", { awaitingRoll: true, test: isRpTestId(ctx.liveId) }),
    );
    return true;
}
export async function announceStreetDefenseRoll(
    client: DreemyClient,
    i: ButtonInteraction,
    uuid: string,
    kind: StreetDefenseKind,
): Promise<boolean> {
    await i.deferReply();
    const match = await streetMatchById(client, uuid),
        state = match ? streetStateOf(match) : null;
    if (!state?.pendingAction || !state.pendingSide || !state.pendingControllerId)
        throw new Error("Este lance não está mais aguardando defesa.");
    if (isSentOff(state, i.user.id)) throw new Error("Você foi expulso e não pode atuar nesta partida.");
    if (state.competition && state.competition.guildId !== i.guildId) throw new Error("Partida de outro servidor.");
    const side = sideOf(state, i.user.id);
    if (side !== state.pendingSide || (i.user.id !== state.pendingControllerId && pendingAge(state) < STREET_REACTION_MS))
        throw new Error("Aguarde sua vez de defender.");
    const sheet = state.competition ? matchSheet(state, i.user.id) : await loadSheetView(client, i.user.id);
    if (!sheet) throw new Error("Ficha não encontrada.");
    const action: DisplayAction = { kind: "defense", defense: kind, attr: oppositionAttr(state.pendingAction.action) ?? "desarme" };
    const view = toSideView(state, side!);
    await enqueue(
        {
            actorId: i.user.id,
            guildId: i.guildId!,
            liveId: `street:${uuid}`,
            before: fingerprint(state),
            source: i,
            run: (sample) =>
                withActionRoll(sample, 0, async () => {
                    const result = await resolvePending(client, uuid, i.user.id, kind);
                    if (!result.ok) throw new Error(result.error);
                    await i.editReply({
                        content: "",
                        attachments: [],
                        ...rpActionMessage(result.text),
                        components: [],
                        allowedMentions: { parse: [] },
                    });
                }),
        },
        formatRpAction(action, sheet, view, view, "", { awaitingRoll: true, scoreboard: streetText(state, "").trim() }),
    );
    return true;
}
export async function handleRpRoll(client: DreemyClient, i: ButtonInteraction): Promise<void> {
    prune();
    const token = i.customId.slice(RP_ROLL_PREFIX.length),
        q = queues.get(token);
    if (!q || q.actorId !== i.user.id || q.guildId !== i.guildId || q.busy || (await isUserBlacklisted(client, i.user.id))) {
        await i.reply({
            content:
                "Rolagem expirada, já usada ou pertencente a outro jogador. Envie o comando novamente se o lance não tiver sido resolvido.",
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    q.busy = true;
    await i.deferUpdate();
    try {
        let state: MatchState | undefined;
        if (isStreetLiveId(q.liveId)) {
            const match = await streetMatchById(client, rawStreetId(q.liveId));
            state = match ? (streetStateOf(match) ?? undefined) : undefined;
        } else {
            const current = await requireLive(client, q.source);
            if (!("error" in current) && current.liveId === q.liveId) state = current.state;
        }
        if (!state || fingerprint(state) !== q.before)
            throw new Error("O jogo mudou enquanto você aguardava. Confira /partida status e envie a ação novamente.");
        // Este é o primeiro sorteio real do lance; nunca acontece ao enviar o comando.
        const sample = Math.random();
        await q.run(sample);
    } catch (error) {
        await q.source.editReply({
            content: "",
            attachments: [],
            ...rpActionMessage(`> *${error instanceof Error ? error.message : "Não foi possível rolar agora."}*`),
            components: [],
        });
    } finally {
        queues.delete(token);
        // Não remove os botões da oposição que o motor acabou de publicar.
        const message = await q.source.fetchReply().catch(() => null);
        if (
            message?.components.some(
                (component) =>
                    "components" in component &&
                    component.components.some((entry) => "customId" in entry && entry.customId === `${RP_ROLL_PREFIX}${token}`),
            )
        ) {
            await q.source.editReply({ components: [] }).catch(() => undefined);
        }
    }
}

export async function announceRpRoll(client: DreemyClient, i: ChatInputCommandInteraction, command: Command): Promise<boolean> {
    try {
        return await announceRpRollUnchecked(client, i, command);
    } catch (error) {
        await i.editReply({
            content: "",
            attachments: [],
            ...rpActionMessage(`> *${competitionError(error)}*`),
            components: [],
            allowedMentions: { parse: [] },
        });
        return true;
    }
}

/** Public, personal roll button for shootout actions launched from the competition panel. */
export async function announceCompetitionPenaltyRoll(
    client: DreemyClient,
    interaction: ButtonInteraction,
    fixtureId: string,
    defend: boolean,
    run: () => Promise<unknown>,
): Promise<void> {
    await interaction.deferReply();
    const row = await client.prisma.dreemyrp_street_matches.findUnique({ where: { competitionFixtureId: fixtureId } });
    const state = row?.state as StreetMatchState | null;
    if (!row || !state || state.competition?.guildId !== interaction.guildId || state.phase !== "penalties")
        throw new Error("Esta partida não está em disputa de pênaltis neste servidor.");
    if (isSentOff(state, interaction.user.id)) throw new Error("Você foi expulso e não pode participar da disputa.");
    const shootout = state.competition.shootout;
    if (!shootout?.ready.home || !shootout.ready.away) throw new Error("Os dois capitães precisam confirmar a ordem dos cobradores.");
    const { keeper } = await import("../competitions/penalties");
    if (defend) {
        if (!shootout.pending) throw new Error("Nenhuma cobrança aguarda defesa.");
        if (keeper(state, shootout.pending.side === "home" ? "away" : "home").discordId !== interaction.user.id)
            throw new Error("Esta defesa pertence ao goleiro designado.");
    } else {
        if (shootout.pending) throw new Error("Aguarde a defesa da cobrança anterior.");
        const side = shootout.kicks.length % 2 === 0 ? "home" : "away";
        const order = shootout.orders[side];
        const index = shootout.kicks.filter((k) => k.side === side).length % order.length;
        if (order[index] !== interaction.user.id) throw new Error("Aguarde sua vez na ordem de cobradores.");
    }
    const sheet = matchSheet(state, interaction.user.id);
    if (!sheet) throw new Error("Ficha não encontrada na escalação.");
    await enqueue(
        {
            actorId: interaction.user.id,
            guildId: interaction.guildId!,
            liveId: `street:${row.uuid}`,
            source: interaction,
            before: fingerprint(state),
            run: (sample) => withActionRoll(sample, 0, run),
        },
        formatRpAction({ kind: "shootout", defend }, sheet, state, state, "", { awaitingRoll: true }),
    );
}
