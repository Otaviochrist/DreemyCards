import { randomUUID } from "node:crypto";
import { kickoffState, type MatchState, type SheetView } from "./types";
const PREFIX = "rp-test:";
type Session = { liveId: string; guildId: string; userId: string; sheet: SheetView; state: MatchState; expiresAt: number };
const sessions = new Map<string, Session>();
export function isRpTestId(id: string): boolean {
    return id.startsWith(PREFIX);
}
export function getRpTest(guildId: string | null, userId: string): Session | null {
    const key = `${guildId}:${userId}`,
        session = sessions.get(key);
    if (session && session.expiresAt > Date.now()) return session;
    sessions.delete(key);
    return null;
}
export function stopRpTest(guildId: string | null, userId: string): void {
    sessions.delete(`${guildId}:${userId}`);
}
export function startRpTest(guildId: string, sheet: SheetView, sector: number, situation: string, npcConst: number): Session {
    for (const [key, s] of sessions) if (s.expiresAt <= Date.now()) sessions.delete(key);
    while (sessions.size >= 500) sessions.delete(sessions.keys().next().value!);
    const liveId = `${PREFIX}${randomUUID()}`,
        state = kickoffState(liveId, npcConst);
    state.sector = sector;
    state.deadBall = null;
    state.phase = "open";
    if (situation === "defense") state.possession = "npc";
    if (situation === "receive" || situation === "aerial") {
        state.needsControl = true;
        state.aerial = situation === "aerial";
        state.phase = "await_control";
    }
    if (["fk", "pen", "throwin", "goalkick"].includes(situation)) {
        state.deadBall = situation as "fk" | "pen" | "throwin" | "goalkick";
        state.phase = "dead";
    }
    const session = { liveId, guildId, userId: sheet.discordId, sheet, state, expiresAt: Date.now() + 3600_000 };
    sessions.set(`${guildId}:${sheet.discordId}`, session);
    return session;
}
export function saveRpTest(guildId: string | null, userId: string, liveId: string, state: MatchState): void {
    const session = getRpTest(guildId, userId);
    if (!session || session.liveId !== liveId) throw new Error("Partida de teste expirada. Use /partida testar novamente.");
    session.state = { ...state, lastActorKey: null };
}
