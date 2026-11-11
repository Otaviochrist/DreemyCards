import { readLineup } from "../competitions/json";
import { ensureClubBudget } from "../economy/clubs";
import { activeContract } from "../economy/contractTerms";
import { requireNoLoan } from "../economy/loans";
import { budgetForClub, OWNER_WAGE_PERCENT } from "../config/clubEconomy";
import { assertFreeForMatch, MatchParticipationError } from "./participation";
import { queuePlayerRoles } from "./playerRoles";
import { readMatchState, readStreetState } from "./stateJson";
import { allocatePromise } from "./promise";
import type { PrismaClient } from "@prisma/client";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { RESPEC_BASE_PRICE, type RpPosition } from "../config/rp";
import { ensureWallet, financialTransaction, ledger, moveWallet, type Tx } from "../economy/wallet";
import { initialSheetProgress } from "./store";

export type RespecResult = { ok: true } | { ok: false; cause: string };

/** Preço da redistribuição: a primeira é grátis; depois dobra a cada uso. */
export function respecPrice(respecs: number): bigint {
    if (respecs < 1) return 0n;
    return RESPEC_BASE_PRICE * 2n ** BigInt(respecs - 1);
}

/**
 * Redistribui os dados da ficha para o estado inicial da posição, cobrando o preço
 * da carteira pessoal quando não for a primeira vez. Tudo numa única transação financeira.
 */
export async function respecSheet(
    db: PrismaClient | Tx,
    discordId: string,
    faces?: readonly string[],
    expectedId?: string,
): Promise<RespecResult> {
    return financialTransaction(db, async (tx) => {
        const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId } });
        if (!sheet) return { ok: false, cause: "Não há ficha neste Discord." } as const;
        if (!sheet.skillId || (expectedId && sheet.uuid !== expectedId))
            return { ok: false, cause: "A ficha mudou. Abra /ficha novamente." } as const;
        const progress = initialSheetProgress(sheet.position as RpPosition);
        const hasPromise = Boolean(sheet.promiseFaces?.length);
        const promiseFaces = hasPromise ? (faces ?? sheet.promiseFaces) : [];
        if (hasPromise) {
            const error = allocatePromise(progress, promiseFaces);
            if (error) return { ok: false, cause: error } as const;
        }
        const price = respecPrice(sheet.respecs);
        if (price > 0n) {
            if ((await ensureWallet(tx, discordId)).balance < price) {
                return { ok: false, cause: "Saldo pessoal insuficiente para redistribuir." } as const;
            }
            await moveWallet(tx, discordId, -price, "sheet.respec", discordId);
        }
        await tx.dreemyrp_sheets.update({
            where: { uuid: sheet.uuid },
            data: {
                dice: progress.dice as unknown as InputJsonValue,
                trained: progress.trained,
                respecs: sheet.respecs + 1,
                ...(promiseFaces.length ? { promiseFaces: [...promiseFaces] } : {}),
            },
        });
        return { ok: true } as const;
    });
}

export type CharacterResetRequest = {
    discordId: string;
    expectedSheetId?: string;
    actorId: string;
    guildId: string | null;
    mode: "delete" | "archive";
};

/** Encerra o personagem e seus vínculos em uma única transação, sem chamadas ao Discord. */
export async function resetCharacter(db: PrismaClient | Tx, request: CharacterResetRequest) {
    return financialTransaction(db, async (tx) => {
        const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId: request.discordId } });
        if (!sheet || sheet.uuid !== request.expectedSheetId || (request.mode === "archive" && !sheet.skillId)) return null;
        await requireNoLoan(tx, request.discordId);
        if (sheet.skillId) {
            await assertFreeForMatch(tx, [request.discordId]);
            const lobbies = await tx.dreemycompetitions_fixtures.findMany({
                where: { status: "lobby", readyDeadline: { gt: new Date() } },
                select: { lineup: true },
            });
            for (const fixture of lobbies) {
                const lineup = readLineup(fixture.lineup);
                if ([...(lineup.home?.sheets ?? []), ...(lineup.away?.sheets ?? [])].some((view) => view.id === sheet.uuid))
                    throw new MatchParticipationError(request.discordId);
            }
        }
        // O sorteio pertence ao personagem; o próximo cadastro recebe uma nova oportunidade.
        await tx.dreemyrp_promise_rolls.deleteMany({ where: { discordId: request.discordId } });

        await tx.dreemyeconomy_contracts.updateMany({
            where: { discordId: request.discordId, ...activeContract() },
            data: { endedAt: new Date() },
        });
        await tx.dreemyeconomy_offers.updateMany({
            where: { discordId: request.discordId, status: "pending" },
            data: { status: "cancelled" },
        });
        let clubEffect: "none" | "left" | "transferred" | "closed" = "none";
        let successorContractEnded: string | null = null;
        const membership = await tx.dreemyrp_members.findFirst({
            where: { discordId: request.discordId, leftAt: null },
            orderBy: { joinedAt: "desc" },
        });
        if (membership) {
            const club = await tx.dreemyrp_clubs.findUnique({ where: { uuid: membership.clubId } });
            if (club?.ownerId === request.discordId) {
                if (
                    await tx.dreemyeconomy_loans.findFirst({
                        where: { returnedAt: null, OR: [{ originClubId: club.uuid }, { borrowerClubId: club.uuid }] },
                    })
                )
                    throw new Error("O clube tem empréstimos ativos. Transfira a gestão antes de encerrar esta ficha.");
                const successor = await tx.dreemyrp_members.findFirst({
                    where: { clubId: club.uuid, discordId: { not: request.discordId }, leftAt: null },
                    orderBy: { joinedAt: "asc" },
                });
                if (successor) {
                    const budget = await ensureClubBudget(tx, club.name);
                    const seasonLimit = (budget.weeklyWageCap * OWNER_WAGE_PERCENT) / 100n;
                    const annualLimit = (budgetForClub(club.name).weeklyWageCap * OWNER_WAGE_PERCENT) / 100n;
                    const ended = await tx.dreemyeconomy_contracts.updateMany({
                        where: {
                            clubId: club.uuid,
                            discordId: successor.discordId,
                            ...activeContract(),
                            ...(annualLimit < seasonLimit
                                ? {
                                      AND: {
                                          OR: [
                                              { weeklySalary: { gt: seasonLimit } },
                                              { validUntil: { not: null }, weeklySalary: { gt: annualLimit } },
                                          ],
                                      },
                                  }
                                : { weeklySalary: { gt: seasonLimit } }),
                        },
                        data: { endedAt: new Date() },
                    });
                    if (ended.count) {
                        successorContractEnded = successor.discordId;
                        await ledger(tx, "contract.owner-limit", `user:${successor.discordId}`, 0n, request.actorId, {
                            clubId: club.uuid,
                            resetPlayerId: request.discordId,
                            reason: "Sucessão de dono no reset: salário excedia 40% do teto.",
                        });
                    }
                    await tx.dreemyrp_clubs.update({ where: { uuid: club.uuid }, data: { ownerId: successor.discordId } });
                    await tx.dreemyrp_members.updateMany({
                        where: { clubId: club.uuid, discordId: request.discordId, leftAt: null },
                        data: { leftAt: new Date(), role: "player" },
                    });
                    await tx.dreemyrp_members.update({ where: { uuid: successor.uuid }, data: { role: "owner" } });
                    await tx.dreemyrp_invites.updateMany({
                        where: { clubId: club.uuid, fromId: request.discordId, status: "pending" },
                        data: { status: "cancelled" },
                    });
                    clubEffect = "transferred";
                } else {
                    const lives = await tx.dreemyrp_lives.findMany({ where: { clubId: club.uuid } });
                    for (const live of lives) {
                        const state = readMatchState(live.state, `lives:${live.uuid}`);
                        if (!state) throw new Error("Estado da partida inválido. Peça à staff para revisar o jogo.");
                        if (state.phase === "ended") continue;
                        if (typeof state.bridgeStreetId === "string") {
                            const match = await tx.dreemyrp_street_matches.findUnique({ where: { uuid: state.bridgeStreetId } });
                            if (match?.status === "live") {
                                const matchState = readStreetState(match.state, `street:${match.uuid}`);
                                if (!matchState) throw new Error("Estado da partida inválido. Peça à staff para revisar o jogo.");
                                await tx.dreemyrp_street_matches.update({
                                    where: { uuid: match.uuid },
                                    data: {
                                        status: "done",
                                        state: {
                                            ...matchState,
                                            phase: "ended",
                                            endedReason: "cancelled",
                                            pendingAction: null,
                                            pendingControllerId: null,
                                            pendingSide: null,
                                            pendingSince: null,
                                        } as unknown as InputJsonValue,
                                    },
                                });
                            }
                        }
                        await tx.dreemyrp_lives.update({
                            where: { uuid: live.uuid },
                            data: { state: { ...state, phase: "ended", endedReason: "cancelled" } as unknown as InputJsonValue },
                        });
                    }
                    await tx.dreemyrp_fixtures.updateMany({
                        where: { clubId: club.uuid, status: { in: ["open", "live"] } },
                        data: { status: "cancelled" },
                    });
                    await tx.dreemyrp_invites.updateMany({
                        where: { clubId: club.uuid, status: "pending" },
                        data: { status: "cancelled" },
                    });
                    await tx.dreemyrp_members.updateMany({
                        where: { clubId: club.uuid, leftAt: null },
                        data: { leftAt: new Date() },
                    });
                    await tx.dreemyrp_clubs.update({ where: { uuid: club.uuid }, data: { ownerId: "" } });
                    clubEffect = "closed";
                }
            } else {
                await tx.dreemyrp_members.updateMany({
                    where: { clubId: membership.clubId, discordId: request.discordId, leftAt: null },
                    data: { leftAt: new Date() },
                });
                clubEffect = "left";
            }
        }

        await ledger(tx, request.mode === "archive" ? "sheet.archive" : "sheet.reset", `user:${request.discordId}`, 0n, request.actorId, {
            sheetId: sheet.uuid,
            promiseRollReleased: true,
        });
        if (request.mode === "archive") {
            await tx.dreemyrp_sheet_archive.create({
                data: { uuid: sheet.uuid, discordId: sheet.discordId, snapshot: JSON.parse(JSON.stringify(sheet)) },
            });
        }
        await tx.dreemyrp_sheets.delete({ where: { uuid: sheet.uuid } });
        await queuePlayerRoles(tx, request.guildId, request.discordId, true);
        return { sheet, clubEffect, successorContractEnded };
    });
}
