import { randomUUID } from "node:crypto";
import { isSentOff } from "./discipline";
import type { NarrationState, StreetMatchState, StreetSide } from "./types";

export function newNarration(homePlayers: string[], awayPlayers: string[]): NarrationState {
    return {
        revision: 0,
        modes: { home: homePlayers.length ? "manual" : "automatic", away: awayPlayers.length ? "manual" : "automatic" },
        assignments: {},
        invitations: {},
    };
}
export function npcSide(id: string): StreetSide | null {
    return /^npc:(home|away):\d+$/.test(id) ? (id.split(":")[1] as StreetSide) : null;
}
export function characterSide(state: StreetMatchState, id: string): StreetSide | null {
    if (state.homePlayers.includes(id)) return "home";
    if (state.awayPlayers.includes(id)) return "away";
    const side = npcSide(id);
    return side && state.npcRosters?.[side].some((s) => s.discordId === id) ? side : null;
}
export function characterLabel(id: string): string {
    const side = npcSide(id);
    return side ? `Bot ${Number(id.split(":")[2]) + 1} (${side === "home" ? "Casa" : "Fora"})` : `<@${id}>`;
}
export function controllerFor(state: StreetMatchState, id: string): string | null {
    const side = characterSide(state, id);
    if (!side) return null;
    return npcSide(id) ? (state.narration?.assignments[id] ?? null) : id;
}
export function canControl(state: StreetMatchState, userId: string, id: string): boolean {
    const side = characterSide(state, id);
    const playerSide = state.homePlayers.includes(userId) ? "home" : state.awayPlayers.includes(userId) ? "away" : null;
    return (
        !!side &&
        (!npcSide(id) || !playerSide || playerSide === side) &&
        !isSentOff(state, id) &&
        (!npcSide(id) || state.narration?.modes[side] === "manual") &&
        controllerFor(state, id) === userId
    );
}
export function controlledCharacters(state: StreetMatchState, userId: string): string[] {
    return [
        ...state.homePlayers,
        ...state.awayPlayers,
        ...Object.values(state.npcRosters ?? {})
            .flat()
            .map((s) => s.discordId),
    ].filter((id) => canControl(state, userId, id));
}
export function inviteNarrator(
    n: NarrationState,
    npcId: string,
    userId: string,
    invitedBy: string,
    now = Date.now(),
): { state: NarrationState; token: string } {
    const side = npcSide(npcId);
    if (!side || n.modes[side] !== "manual") throw new Error("Este NPC não pode receber narrador humano.");
    const token = randomUUID();
    const invitations = Object.fromEntries(Object.entries(n.invitations).filter(([, v]) => v.expiresAt > now && v.npcId !== npcId));
    invitations[token] = { npcId, userId, invitedBy, expiresAt: now + 10 * 60_000 };
    return { state: { ...n, revision: n.revision + 1, invitations }, token };
}
export function acceptNarrator(n: NarrationState, token: string, userId: string, now = Date.now()): NarrationState {
    const invitation = n.invitations[token];
    if (!invitation || invitation.expiresAt <= now || invitation.userId !== userId)
        throw new Error("Convite expirado ou destinado a outra pessoa.");
    const side = npcSide(invitation.npcId);
    if (!side || n.modes[side] !== "manual") throw new Error("Este time não usa narradores humanos.");
    const opposing = Object.entries(n.assignments).some(([id, owner]) => owner === userId && npcSide(id) !== side);
    if (opposing) throw new Error("Você já narra o time adversário nesta partida.");
    const invitations = { ...n.invitations };
    delete invitations[token];
    return { ...n, revision: n.revision + 1, invitations, assignments: { ...n.assignments, [invitation.npcId]: userId } };
}
export function replacePendingController(state: StreetMatchState): StreetMatchState {
    if (!state.pendingDefenderId) return state;
    // Preserve the character, action, attack sample and reaction deadline.
    return { ...state, pendingControllerId: controllerFor(state, state.pendingDefenderId) ?? state.pendingDefenderId };
}
