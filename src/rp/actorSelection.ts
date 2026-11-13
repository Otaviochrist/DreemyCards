import { pendingDefenseLabel } from "./defenseUi";
import { reservesPlayer } from "./participation";
import { randomUUID } from "node:crypto";
import {
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    StringSelectMenuBuilder,
    type ChatInputCommandInteraction,
    type Interaction,
    type ModalSubmitInteraction,
} from "discord.js";
import type DreemyClient from "../client";
import type Command from "../controllers/commandStructure";
import { actionFromInteraction } from "./actionUi";
import { canControl, characterLabel, characterSide, controlledCharacters } from "./narration";
import { isUserBlacklisted } from "../security/authorization";
import { streetStateOf, streetInGuild } from "./streetMatch";
import { withStreetBots, activeBots, activeHumans, botById } from "./streetRoster";
import { loadSheetView } from "./play";
import { withSelectedActor } from "./actorContext";
import { actorKey, type StreetMatchState } from "./types";
import { announceRpRoll } from "./rollFlow";
import { userErrorText } from "../functions/userError";

const PREFIX = "rp:actor:";
type Intent = {
    userId: string;
    guildId: string;
    matchId: string;
    revision: number;
    expiresAt: number;
    source: ChatInputCommandInteraction;
    command: Command;
    actors: string[];
    targets: string[];
};
const intents = new Map<string, Intent>();
// This adapter retains slash options but uses the modal's response token and real user.
function resumedInteraction(source: ChatInputCommandInteraction, modal: ModalSubmitInteraction): ChatInputCommandInteraction {
    return new Proxy(modal, {
        get(target, key) {
            if (key === "options" || key === "commandName") return source[key];
            const value = Reflect.get(target, key, target);
            return typeof value === "function" ? value.bind(target) : value;
        },
    }) as unknown as ChatInputCommandInteraction;
}
export async function chooseActor(client: DreemyClient, i: ChatInputCommandInteraction, command: Command): Promise<boolean> {
    const action = actionFromInteraction(i);
    if (!action || action.kind === "shootout" || !i.guildId) return false;
    const receives =
        action.kind === "pass" ||
        (action.kind === "header" && action.header === "passe") ||
        (action.kind === "setPiece" && ["throwin", "corner", "gkLaunch"].includes(action.piece));
    const rows = await client.prisma.dreemyrp_street_matches.findMany({ where: { status: "live" } });
    const matches = [];
    for (const row of rows) {
        const state = streetStateOf(row);
        if (!state || !reservesPlayer(row, i.user.id) || !(await streetInGuild(client, row, i.guildId))) continue;
        const narrates = Object.entries(state.narration?.assignments ?? {}).some(
            ([id, user]) => user === i.user.id && canControl(state, user, id),
        );
        const side = characterSide(state, i.user.id);
        const needsTarget =
            receives &&
            side &&
            canControl(state, i.user.id, i.user.id) &&
            (side === "home" ? state.homePlayers : state.awayPlayers).length < 7;
        if (narrates || needsTarget) matches.push(row);
    }
    if (!matches.length) return false;
    if (matches.length > 1) {
        await i.reply({
            content:
                "Você está vinculado a mais de uma partida ativa. Só é permitida uma por vez, como jogador ou narrador. Remova sua narração extra pelo painel de narradores ou peça à staff para encerrar o jogo antigo. Partidas: " +
                matches
                    .map((row) => `\`${row.uuid}\``)
                    .join(", ")
                    .slice(0, 1300),
            flags: MessageFlags.Ephemeral,
        });
        return true;
    }
    const row = matches[0];
    if (row.channelId) {
        const channel = await client.channels.fetch(row.channelId).catch(() => null);
        if (!channel || !("guildId" in channel) || channel.guildId !== i.guildId) return false;
    }
    const raw = streetStateOf(row)!;
    const sheets = raw.playerSheets
        ? Object.values(raw.playerSheets)
        : raw.competition
          ? Object.values(raw.competition.sheets)
          : (await Promise.all([...raw.homePlayers, ...raw.awayPlayers].map((id) => loadSheetView(client, id)))).filter((s) => s !== null);
    const state = withStreetBots(raw, sheets);
    const actors = controlledCharacters(state, i.user.id);
    const labelFor = (id: string) => {
        if (id === i.user.id) return "Minha ficha";
        const npc = botById(state, id);
        return npc
            ? `${characterLabel(id)} · ${npc.position.toUpperCase()}`
            : (client.users?.cache.get(id)?.displayName ?? `Jogador ${id}`).slice(0, 100);
    };
    const sheetFor = (id: string) => botById(state, id) ?? sheets.find((s) => s.discordId === id) ?? null;
    let candidates = actors;
    const confirmDefender = action.kind === "defense" && Boolean(state.pendingDefenderId?.startsWith("npc:"));
    if (action.kind === "defense" && state.pendingAction) {
        const required = state.pendingDefenderId ?? state.pendingControllerId;
        if (required?.startsWith("npc:")) {
            // A named defender must not be replaced by another NPC of the same narrator.
            if (!actors.includes(required))
                throw new Error(`A defesa deste lance é de ${pendingDefenseLabel(state)}. Use o personagem indicado.`);
            candidates = [required];
        } else {
            // Human defenses keep the existing teammate fallback after the reaction deadline.
            candidates = actors.filter((id) => id === i.user.id);
        }
    } else if (action.kind === "setPiece" && action.piece === "gkLaunch") {
        candidates = actors.filter((id) => sheetFor(id)?.position === "gk");
        if (!candidates.length) throw new Error("Somente o goleiro do time pode executar o lançamento.");
    } else {
        const holderKey = state.ballHolder ? actorKey(state.ballHolder) : state.deadBall ? state.lastActorKey : null;
        const holder = holderKey ? actors.find((id) => sheetFor(id) && `s:${sheetFor(id)!.id}` === holderKey) : undefined;
        if (holder) candidates = [holder];
    }
    const side = characterSide(state, candidates[0]);
    if (!side) return false;
    const targets = receives ? [...activeHumans(state, side), ...activeBots(state, side).map((s) => s.discordId)] : [];
    if (candidates.length === 1 && !targets.length && !confirmDefender) {
        await withSelectedActor(
            { matchId: row.uuid, characterId: candidates[0], userId: i.user.id, revision: state.narration?.revision ?? 0 },
            async () => {
                if (!(await announceRpRoll(client, i, command))) await command.handleExecution(client, i);
            },
        );
        return true;
    }
    for (const [key, intent] of intents) if (intent.expiresAt <= Date.now()) intents.delete(key);
    if (intents.size >= 500) throw new Error("Muitas ações aguardam escolha de personagem. Tente novamente.");
    const token = randomUUID();
    const modal = new ModalBuilder().setCustomId(`${PREFIX}${token}`).setTitle("Escolher personagem");
    if (candidates.length > 1 || confirmDefender)
        modal.addLabelComponents(
            new LabelBuilder()
                .setLabel(confirmDefender ? "Confirme o defensor deste lance" : "Quem executará o lance?")
                .setStringSelectMenuComponent(
                    new StringSelectMenuBuilder()
                        .setCustomId("actor")
                        .addOptions(candidates.map((id) => ({ label: labelFor(id), value: id }))),
                ),
        );
    if (targets.length)
        modal.addLabelComponents(
            new LabelBuilder().setLabel("Quem receberá a bola?").setStringSelectMenuComponent(
                new StringSelectMenuBuilder().setCustomId("target").addOptions(
                    targets.map((id) => ({
                        label: labelFor(id),
                        value: id,
                    })),
                ),
            ),
        );
    intents.set(token, {
        userId: i.user.id,
        guildId: i.guildId,
        matchId: row.uuid,
        revision: state.narration?.revision ?? 0,
        expiresAt: Date.now() + 10 * 60_000,
        source: i,
        command,
        actors: candidates,
        targets,
    });
    try {
        await i.showModal(modal);
    } catch (error) {
        intents.delete(token);
        throw error;
    }
    return true;
}
export async function handleActorSelection(client: DreemyClient, i: Interaction): Promise<boolean> {
    if (!i.isModalSubmit() || !i.customId.startsWith(PREFIX)) return false;
    const token = i.customId.slice(PREFIX.length);
    const intent = intents.get(token);
    if (!intent || intent.userId !== i.user.id || intent.guildId !== i.guildId || intent.expiresAt <= Date.now()) {
        await i.reply({
            content: "Escolha expirada ou pertencente a outra pessoa. Envie o comando novamente.",
            flags: MessageFlags.Ephemeral,
        });
        return true;
    }
    intents.delete(token);
    try {
        if (await isUserBlacklisted(client, i.user.id)) throw new Error("Você não pode executar esta ação.");
        const row = await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: intent.matchId } });
        const state: StreetMatchState | null = row ? streetStateOf(row) : null;
        const characterId = intent.actors.length === 1 ? intent.actors[0] : i.fields.getStringSelectValues("actor")[0];
        const targetId = intent.targets.length ? i.fields.getStringSelectValues("target")[0] : undefined;
        if (
            !state ||
            row!.status !== "live" ||
            !(await streetInGuild(client, row!, i.guildId)) ||
            (state.narration?.revision ?? 0) !== intent.revision ||
            !intent.actors.includes(characterId) ||
            !canControl(state, i.user.id, characterId)
        )
            throw new Error("A atribuição mudou ou o personagem não pode atuar. Envie o comando novamente.");
        if (targetId && (!intent.targets.includes(targetId) || targetId === characterId))
            throw new Error("Escolha outro personagem do mesmo time para receber.");
        const resumed = resumedInteraction(intent.source, i);
        await withSelectedActor(
            { matchId: intent.matchId, characterId, userId: i.user.id, revision: intent.revision, targetId },
            async () => {
                if (!(await announceRpRoll(client, resumed, intent.command))) await intent.command.handleExecution(client, resumed);
            },
        );
    } catch (error) {
        const content = userErrorText(error, "personagem", "Não foi possível escolher o personagem.");
        if (i.deferred || i.replied) await i.editReply({ content, components: [] });
        else await i.reply({ content, flags: MessageFlags.Ephemeral });
    }
    return true;
}
