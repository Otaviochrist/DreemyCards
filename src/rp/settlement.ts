import type DreemyClient from "../client";
import { Prisma } from "@prisma/client";
import { financialTransaction, ledger, type Tx } from "../economy/wallet";
import { XP_PER_MATCH, type RpSkillId } from "../config/rp";
import { rollInjury } from "./engine";
import { recordInjury } from "./matchOverview";
import { readMatchState, readStreetState } from "./stateJson";
import type { MatchState } from "./types";

const json = (state: MatchState) => state as unknown as Prisma.InputJsonValue;
async function rewardPlayers(tx: Tx, fixtureId: string, players: string[], resting: string[], state: MatchState): Promise<void> {
    for (const id of new Set([...players, ...resting])) {
        const sourceKey = `rp.effects:${fixtureId}:${id}`;
        if (await tx.dreemyeconomy_ledger.findUnique({ where: { sourceKey } })) continue;
        const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId: id } });
        if (!sheet) continue;
        const played = players.includes(id);
        const injury = played ? rollInjury(Math.random, (sheet.skillId as RpSkillId | null) ?? null) : 0;
        if (played) recordInjury(state, id, injury, "home");
        await tx.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: played
                ? {
                      xp: { increment: XP_PER_MATCH },
                      lastOfficialAt: new Date(),
                      officialStreak: 0,
                      injuryGames: { increment: injury },
                  }
                : { injuryGames: Math.max(0, sheet.injuryGames - 1), officialStreak: { increment: 1 } },
        });
        await ledger(
            tx,
            played ? "rp.xp" : "rp.recovery",
            `user:${id}`,
            0n,
            undefined,
            { fixtureId, injury, xp: played ? XP_PER_MATCH : 0 },
            sourceKey,
        );
    }
}
/** Transaction and unique effect keys make restarts and concurrent retries safe. */
export async function settleScheduledStreet(client: DreemyClient, uuid: string): Promise<void> {
    await financialTransaction(client.prisma, async (tx) => {
        const row = await tx.dreemyrp_street_matches.findUnique({ where: { uuid } });
        const state = readStreetState(row?.state, `street:${uuid}`);
        if (!row || !state?.clubFixture || state.phase !== "ended" || state.legacySettlement?.completed) return;
        const meta = state.clubFixture;
        const fixture = await tx.dreemyrp_fixtures.findUnique({ where: { uuid: meta.fixtureId } });
        if (!fixture) throw new Error("Agendamento da partida não encontrado.");
        const eligible = state.homePlayers;
        if (meta.reward && state.endedReason === "fulltime") await rewardPlayers(tx, meta.fixtureId, eligible, meta.resting, state);
        state.legacySettlement = { completed: true, players: eligible };
        if (state.overview) state.overview.ready = true;
        await tx.dreemyrp_street_matches.update({ where: { uuid }, data: { state: json(state), status: "done" } });
        await tx.dreemyrp_lives.update({
            where: { fixtureId: meta.fixtureId },
            data: {
                state: json({ ...state, bridgeStreetId: uuid, overview: state.overview ? { ...state.overview, ready: false } : undefined }),
            },
        });
        await tx.dreemyrp_fixtures.update({
            where: { uuid: meta.fixtureId },
            data: { status: state.endedReason === "cancelled" ? "cancelled" : state.endedReason === "wo" ? "wo" : "done" },
        });
    });
}
export async function settleLegacyMatch(client: DreemyClient, liveId: string): Promise<void> {
    await financialTransaction(client.prisma, async (tx) => {
        const live = await tx.dreemyrp_lives.findUnique({ where: { uuid: liveId } });
        const state = readMatchState(live?.state, `lives:${liveId}`);
        if (!live || !state || state.phase !== "ended" || state.legacySettlement?.completed || "clubFixture" in state) return;
        const fixture = await tx.dreemyrp_fixtures.findUnique({ where: { uuid: live.fixtureId } });
        if (!fixture) return;
        // Historical completed games have no per-player receipt: never regrant their rewards.
        const historical = !state.legacySettlement && ["done", "wo", "cancelled"].includes(fixture.status);
        const roster = await tx.dreemyrp_members.findMany({ where: { clubId: live.clubId, leftAt: null } });
        const players = state.legacySettlement?.players ?? roster.map((m) => m.discordId);
        if (!historical && fixture.competition !== "Amistoso" && state.endedReason === "fulltime") {
            const sheets = await tx.dreemyrp_sheets.findMany({ where: { discordId: { in: players } } });
            await rewardPlayers(
                tx,
                live.fixtureId,
                sheets.filter((s) => !s.injuryGames).map((s) => s.discordId),
                sheets.filter((s) => s.injuryGames > 0).map((s) => s.discordId),
                state,
            );
        }
        state.legacySettlement = { completed: true, players };
        if (state.overview) state.overview.ready = true;
        await tx.dreemyrp_lives.update({ where: { uuid: liveId }, data: { state: json(state) } });
        await tx.dreemyrp_fixtures.update({
            where: { uuid: live.fixtureId },
            data: { status: state.endedReason === "cancelled" ? "cancelled" : state.endedReason === "wo" ? "wo" : "done" },
        });
    });
}
export async function recoverMatchEffects(client: DreemyClient): Promise<void> {
    const rows = await client.prisma.dreemyrp_lives.findMany({
        where: {
            state: { path: ["phase"], equals: "ended" },
            OR: [
                { state: { path: ["legacySettlement", "completed"], equals: false } },
                { state: { path: ["legacySettlement", "completed"], equals: Prisma.AnyNull } },
            ],
        },
        take: 20,
        orderBy: { updatedAt: "asc" },
    });
    for (const row of rows) {
        try {
            const state = readMatchState(row.state, `lives:${row.uuid}`);
            if (!state) continue;
            if (state.bridgeStreetId) await settleScheduledStreet(client, state.bridgeStreetId);
            else await settleLegacyMatch(client, row.uuid);
        } catch (error) {
            console.error("[rp] Falha ao recuperar efeitos:", error instanceof Error ? error.message : error);
        }
    }
    const streets = await client.prisma.dreemyrp_street_matches.findMany({
        where: {
            status: "done",
            state: { path: ["clubFixture", "fixtureId"], not: Prisma.AnyNull },
            OR: [
                { state: { path: ["legacySettlement", "completed"], equals: false } },
                { state: { path: ["legacySettlement", "completed"], equals: Prisma.AnyNull } },
            ],
        },
        take: 20,
        orderBy: { updatedAt: "asc" },
    });
    for (const row of streets) {
        try {
            await settleScheduledStreet(client, row.uuid);
        } catch (error) {
            console.error("[rp] Falha ao recuperar jogo agendado:", error instanceof Error ? error.message : error);
        }
    }
}
