import { randomUUID } from "node:crypto";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";

const CONFIRMATION_TTL_MS = 10 * 60_000;
const MAX_PENDING_CONFIRMATIONS = 500;

export type PendingAdminAction =
    | { kind: "seasonClose"; seasonId: string }
    | { kind: "matchReset"; targetId: string | null }
    | { kind: "sheetReset"; targetId: string; archive: boolean; sheetId?: string }
    | { kind: "matchRemove"; matchId: string }
    | { kind: "playerRemove"; targetId: string; cardId: string };

export const pendingConfirmations = new Map<string, { actorId: string; action: PendingAdminAction; expiresAt: number }>();

export function createConfirmation(actorId: string, action: PendingAdminAction): string {
    const now = Date.now();
    for (const [token, pending] of pendingConfirmations) {
        if (pending.expiresAt <= now) pendingConfirmations.delete(token);
    }
    while (pendingConfirmations.size >= MAX_PENDING_CONFIRMATIONS) {
        const oldest = pendingConfirmations.keys().next().value;
        if (oldest === undefined) break;
        pendingConfirmations.delete(oldest);
    }
    const token = randomUUID();
    pendingConfirmations.set(token, { actorId, action, expiresAt: now + CONFIRMATION_TTL_MS });
    return token;
}

export function parseAddRemove(raw: string): boolean | null {
    const value = raw.trim().toLowerCase();
    if (["adicionar", "adiciona", "add"].includes(value)) return true;
    if (["remover", "remove"].includes(value)) return false;
    return null;
}

export function confirmRow(confirmId: string, cancelId: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(confirmId).setLabel("Confirmar").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(cancelId).setLabel("Cancelar").setStyle(ButtonStyle.Secondary),
    );
}
