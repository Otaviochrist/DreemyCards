import { freezePlayerStatistics, readPlayerStatistics, unavailableStatistics } from "./playerRankings";
import { freezePlayerActions, readPlayerActions } from "./career";
import { recordInjury } from "../rp/matchOverview";
import type { MatchState } from "../rp/types";
import type { PrismaClient, dreemycompetitions_fixtures as Fixture } from "@prisma/client";
import { XP_PER_MATCH, type RpSkillId } from "../config/rp";
import { financialTransaction, ledger, type Tx } from "../economy/wallet";
import { rollInjury } from "../rp/engine";
import type { SheetView } from "../rp/types";
import { configOf, json, requireStaff, type StaffActor } from "./config";
import { readLineup, readMatchResult } from "./json";
import { edition, queue } from "./service";

export type LineupSide = {
    captain: string;
    players: string[];
    sheets: SheetView[];
    resting: { sheetId: string; games: number }[];
    ready: boolean;
    clubId: string | null;
};
export type FixtureLineup = { home?: LineupSide; away?: LineupSide };
export type FixtureResult = { homeGoals: number; awayGoals: number; homePenalties?: number; awayPenalties?: number; wo?: boolean };
export function validateResult(result: FixtureResult) {
    for (const value of [result.homeGoals, result.awayGoals])
        if (!Number.isInteger(value) || value < 0 || value > 99) throw new Error("Gols devem ficar entre 0–99.");
    if ((result.homePenalties === undefined) !== (result.awayPenalties === undefined))
        throw new Error("Informe os dois placares de pênaltis.");
    if (result.wo && result.homePenalties !== undefined) throw new Error("W.O. não usa disputa de pênaltis.");
    for (const value of [result.homePenalties, result.awayPenalties])
        if (value !== undefined && (!Number.isInteger(value) || value < 0 || value > 999)) throw new Error("Placar de pênaltis inválido.");
    if (result.homePenalties !== undefined && result.homePenalties === result.awayPenalties)
        throw new Error("Disputa de pênaltis não pode ficar empatada.");
    if (result.wo && !((result.homeGoals === 3 && result.awayGoals === 0) || (result.homeGoals === 0 && result.awayGoals === 3)))
        throw new Error("W.O. deve registrar 3–0 ou 0–3.");
}
export async function winnerFor(tx: Tx, f: Fixture, result: FixtureResult): Promise<string | null> {
    const e = await tx.dreemycompetitions_editions.findUniqueOrThrow({ where: { uuid: f.editionId } });
    if (e.format === "league" || (e.format === "groups" && f.stage === 0)) {
        if (result.homePenalties !== undefined) throw new Error("Liga/grupos não usam pênaltis para resultado empatado.");
        return result.homeGoals > result.awayGoals ? f.homeId : result.awayGoals > result.homeGoals ? f.awayId : null;
    }
    if (configOf(e.config).legs === 2 && f.leg === 1) {
        if (result.homePenalties !== undefined) throw new Error("Primeiro jogo não tem disputa decisiva.");
        return null;
    }
    let home = result.homeGoals,
        away = result.awayGoals;
    if (f.leg === 2) {
        const first = await tx.dreemycompetitions_fixtures.findFirst({
            where: { editionId: f.editionId, stage: f.stage, tieId: f.tieId, leg: 1 },
        });
        if (!first || !["done", "wo"].includes(first.status)) throw new Error("Conclua o jogo de ida antes da volta.");
        home += first.awayGoals ?? 0;
        away += first.homeGoals ?? 0;
    }
    if (result.wo) return result.homeGoals > result.awayGoals ? f.homeId : f.awayId;
    if (home !== away) {
        if (result.homePenalties !== undefined) throw new Error("Não há empate agregado para disputa de pênaltis.");
        return home > away ? f.homeId : f.awayId;
    }
    if (result.homePenalties === undefined) throw new Error("Empate decisivo precisa ser resolvido em prorrogação/pênaltis.");
    return result.homePenalties > (result.awayPenalties ?? 0) ? f.homeId : f.awayId;
}
export async function settleFixture(
    tx: Tx,
    f: Fixture,
    result: FixtureResult,
    actorId: string,
    reason: string,
    applyEffects: boolean,
    matchState?: MatchState,
) {
    validateResult(result);
    const winnerId = await winnerFor(tx, f, result),
        lineup = readLineup(f.lineup, `fixture:${f.uuid}`);
    const revision = f.revision + 1;
    let playerStatistics = result.wo ? unavailableStatistics() : freezePlayerStatistics(matchState, f.uuid, result);
    let playerActions = result.wo ? undefined : freezePlayerActions(matchState, f.uuid, lineup);
    if (!matchState && !result.wo && f.revision > 0) {
        const previous = await tx.dreemycompetitions_results.findUnique({
            where: { fixtureId_revision: { fixtureId: f.uuid, revision: f.revision } },
        });
        const stored = readMatchResult(previous?.result, `fixture:${f.uuid}:${f.revision}`);
        if (f.homeGoals === result.homeGoals && f.awayGoals === result.awayGoals)
            playerStatistics = readPlayerStatistics(stored?.playerStatistics, result) ?? playerStatistics;
        playerActions = readPlayerActions(stored?.playerActions) ?? playerActions;
    }
    await tx.dreemycompetitions_results.create({
        data: {
            fixtureId: f.uuid,
            revision,
            result: json({ ...result, winnerId, playerStatistics, ...(playerActions ? { playerActions } : {}) }),
            reason,
            actorId,
        },
    });
    if (applyEffects && !result.wo) {
        const seen = new Set<string>();
        for (const side of [lineup.home, lineup.away]) {
            if (!side) continue;
            for (const view of side.sheets) {
                if (seen.has(view.id)) continue;
                seen.add(view.id);
                if (
                    await tx.dreemyeconomy_ledger.findFirst({
                        where: { sourceKey: { in: [`competition.xp:${f.uuid}:${view.id}`, `competition.recovery:${f.uuid}:${view.id}`] } },
                    })
                )
                    continue;
                const sheet = await tx.dreemyrp_sheets.findUnique({ where: { uuid: view.id } });
                if (!sheet) continue;
                const injury = rollInjury(Math.random, (view.skillId as RpSkillId | null) ?? null);
                if (matchState) recordInjury(matchState, view.discordId, injury, side === lineup.home ? "home" : "away");
                await tx.dreemyrp_sheets.update({
                    where: { uuid: sheet.uuid },
                    data: {
                        xp: { increment: XP_PER_MATCH },
                        lastOfficialAt: new Date(),
                        officialStreak: 0,
                        injuryGames: { increment: injury },
                    },
                });
                await ledger(
                    tx,
                    "competition.xp",
                    `user:${view.discordId}`,
                    0n,
                    actorId,
                    { fixtureId: f.uuid, xp: XP_PER_MATCH, injury },
                    `competition.xp:${f.uuid}:${view.id}`,
                );
            }
            for (const rest of side.resting) {
                if (seen.has(rest.sheetId)) continue;
                seen.add(rest.sheetId);
                if (
                    await tx.dreemyeconomy_ledger.findFirst({
                        where: {
                            sourceKey: {
                                in: [`competition.xp:${f.uuid}:${rest.sheetId}`, `competition.recovery:${f.uuid}:${rest.sheetId}`],
                            },
                        },
                    })
                )
                    continue;
                const sheet = await tx.dreemyrp_sheets.findUnique({ where: { uuid: rest.sheetId } });
                if (!sheet || sheet.injuryGames === 0) continue;
                await tx.dreemyrp_sheets.update({
                    where: { uuid: sheet.uuid },
                    data: { injuryGames: { decrement: 1 }, officialStreak: { increment: 1 } },
                });
                await ledger(
                    tx,
                    "competition.recovery",
                    `user:${sheet.discordId}`,
                    0n,
                    actorId,
                    { fixtureId: f.uuid },
                    `competition.recovery:${f.uuid}:${sheet.uuid}`,
                );
            }
        }
    }
    const updated = await tx.dreemycompetitions_fixtures.update({
        where: { uuid: f.uuid },
        data: {
            homeGoals: result.homeGoals,
            awayGoals: result.awayGoals,
            homePenalties: result.homePenalties ?? null,
            awayPenalties: result.awayPenalties ?? null,
            winnerId,
            status: result.wo ? "wo" : "done",
            revision,
            effectsApplied: true,
            settledAt: new Date(),
        },
    });
    const e = await tx.dreemycompetitions_editions.findUniqueOrThrow({ where: { uuid: f.editionId } }),
        teams = await tx.dreemycompetitions_participants.findMany({ where: { uuid: { in: [f.homeId, f.awayId] } } });
    await queue(tx, `result:${f.uuid}:${revision}`, e.channelId, {
        content: `**${e.name}** · ${teams.find((t) => t.uuid === f.homeId)?.name} **${result.homeGoals}–${result.awayGoals}** ${teams.find((t) => t.uuid === f.awayId)?.name}${result.homePenalties !== undefined ? ` · pênaltis ${result.homePenalties}–${result.awayPenalties}` : ""}${result.wo ? " · W.O." : ""}`,
    });
    await queue(tx, `table:result:${f.uuid}:${revision}`, e.channelId, { type: "table", editionId: e.uuid });
    return updated;
}
export async function staffResult(
    db: PrismaClient,
    actor: StaffActor,
    fixtureId: string,
    result: FixtureResult,
    reason: string,
    special = false,
    administrative = false,
) {
    requireStaff(actor);
    if (!reason.trim()) throw new Error("Informe o motivo/descrição do resultado.");
    return financialTransaction(db, async (tx) => {
        const f = await tx.dreemycompetitions_fixtures.findUniqueOrThrow({ where: { uuid: fixtureId } }),
            e = await edition(tx, f.editionId, actor.guildId);
        if (e.status === "draft" || e.status === "cancelled" || f.homeId === f.awayId || f.status === "cancelled")
            throw new Error("Este jogo não aceita resultado.");
        if (e.prizesPaidAt && f.revision > 0 && !special)
            throw new Error("Premiação/encerramento já ocorreu: use correção especial confirmada. Nenhum pagamento será repetido.");
        if (
            e.stage > f.stage &&
            (await tx.dreemycompetitions_fixtures.count({
                where: { editionId: e.uuid, stage: { gt: f.stage }, status: { not: "cancelled" } },
            }))
        )
            throw new Error("Cancele explicitamente as fases posteriores antes da correção.");
        if (
            f.leg === 1 &&
            (e.format === "knockout" || (e.format === "groups" && f.stage > 0)) &&
            (await tx.dreemycompetitions_fixtures.count({
                where: { editionId: e.uuid, stage: f.stage, tieId: f.tieId, leg: 2, status: { in: ["lobby", "live", "done", "wo"] } },
            }))
        )
            throw new Error("Reinicie explicitamente o jogo de volta antes de corrigir a ida; o agregado já foi utilizado.");
        const teams = await tx.dreemycompetitions_participants.findMany({ where: { uuid: { in: [f.homeId, f.awayId] } } });
        const clubs = await tx.dreemyrp_clubs.findMany({ where: { uuid: { in: teams.flatMap((t) => (t.clubId ? [t.clubId] : [])) } } });
        if (!special && e.status === "closed") throw new Error("Use Revisão excepcional para uma competição encerrada.");
        if (!administrative && !result.wo && !f.effectsApplied && clubs.some((c) => c.ownerId))
            throw new Error("Jogo com clube humano precisa ser disputado. Staff pode aplicar W.O. ou corrigir um resultado já existente.");
        await tx.dreemyrp_street_matches.updateMany({
            where: { competitionFixtureId: fixtureId },
            data: { status: result.wo ? "cancelled" : "done" },
        });
        const updated = await settleFixture(
            tx,
            f,
            result,
            actor.id,
            `${special ? "Correção especial pós-encerramento: " : ""}${reason}`,
            false,
        );
        await ledger(tx, "competition.result.staff", `competition:${e.uuid}`, 0n, actor.id, {
            fixtureId,
            revision: updated.revision,
            special,
            reason,
        });
        if (special) {
            await tx.dreemycompetitions_editions.update({ where: { uuid: e.uuid }, data: { status: "review" } });
            await tx.dreemycompetitions_entitlements.updateMany({
                where: { editionId: e.uuid, status: { in: ["pending", "assigned"] } },
                data: { status: "review" },
            });
            await queue(tx, `correction:${fixtureId}:${updated.revision}`, e.channelId, {
                content: `**Atenção:** resultado de competição encerrada corrigido. Prêmios anteriores não foram alterados e destinos precisam de revisão pela staff.`,
            });
        }
        return updated;
    });
}
export async function adjustPrize(
    db: PrismaClient,
    actor: StaffActor,
    id: string,
    clubName: string,
    amount: bigint,
    reason: string,
    key: string,
) {
    requireStaff(actor);
    if (!reason.trim() || !key.trim() || key.length > 80 || amount === 0n)
        throw new Error("Informe valor não zero, motivo e referência única do ajuste.");
    return financialTransaction(db, async (tx) => {
        const e = await edition(tx, id, actor.guildId);
        if (e.status !== "closed") throw new Error("Ajuste especial só após encerramento.");
        const club = await tx.dreemyrp_clubs.findUnique({ where: { name: clubName } });
        if (!club) throw new Error("Clube não encontrado.");
        const budget = await tx.dreemyeconomy_clubs.findUniqueOrThrow({ where: { clubName } }),
            sourceKey = `competition.adjust:${id}:${key}`;
        if (await tx.dreemyeconomy_ledger.findUnique({ where: { sourceKey } })) throw new Error("Referência de ajuste já utilizada.");
        if (budget.transferBalance + amount < 0n) throw new Error("Ajuste causaria saldo negativo.");
        await tx.dreemyeconomy_clubs.update({ where: { clubName }, data: { transferBalance: { increment: amount } } });
        await ledger(tx, "competition.prize.adjust", `club:${clubName}`, amount, actor.id, { editionId: id, reason }, sourceKey);
    });
}
