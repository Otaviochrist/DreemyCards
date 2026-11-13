import type { PrismaClient } from "@prisma/client";
import { SERIE_A_CLUBS } from "../config/serieA";
import {
    acceptOffer,
    changeOwner,
    claimClub,
    counterOffer,
    ensureClubBudget,
    leaveClub,
    marketOriginTerms,
    proposeContract,
    rejectOffer,
    releasePayment,
} from "../economy/clubs";
import { activeContract } from "../economy/contractTerms";
import { financialTransaction } from "../economy/wallet";
import { userErrorText } from "../functions/userError";

export type ClubRef = { uuid: string; name: string; ownerId: string };
export type ServiceResult<T = void> = { ok: true; data: T } | { ok: false; cause: string };

export type ClubFinance = {
    budget: Awaited<ReturnType<typeof ensureClubBudget>>;
    contracts: Awaited<ReturnType<PrismaClient["dreemyeconomy_contracts"]["findMany"]>>;
    loans: Awaited<ReturnType<PrismaClient["dreemyeconomy_loans"]["findMany"]>>;
    committed: bigint;
    season: Awaited<ReturnType<PrismaClient["dreemyeconomy_seasons"]["findUnique"]>>;
    activeBonus: bigint;
    pendingBonus: bigint;
    /** Últimos 8 lançamentos do clube; só preenchido quando `details` é verdadeiro. */
    ledger: Awaited<ReturnType<PrismaClient["dreemyeconomy_ledger"]["findMany"]>>;
};

export type PendingOffer = Awaited<ReturnType<typeof pendingOffersFor>>[number];

/** Regra de negócio volta com o texto do serviço; falha de banco vira o texto genérico (A-19). */
function causeOf(error: unknown): string {
    return userErrorText(error, "clube");
}

async function attempt<T>(task: () => Promise<T>): Promise<ServiceResult<T>> {
    try {
        return { ok: true, data: await task() };
    } catch (error) {
        return { ok: false, cause: causeOf(error) };
    }
}

// ---------- leitura ----------

export async function clubByName(db: PrismaClient, name: string): Promise<ClubRef | null> {
    return db.dreemyrp_clubs.findUnique({ where: { name }, select: { uuid: true, name: true, ownerId: true } });
}

/** Clubes da Série A ainda sem dono, na ordem da configuração. */
export async function vacantClubs(db: PrismaClient): Promise<string[]> {
    const taken = await db.dreemyrp_clubs.findMany({ where: { ownerId: { not: "" } }, select: { name: true } });
    const busy = new Set(taken.map((c) => c.name));
    return SERIE_A_CLUBS.filter((name) => !busy.has(name));
}

/** Dados financeiros do clube para o painel. Garante a existência do orçamento. */
export async function clubFinance(db: PrismaClient, club: ClubRef, details: boolean): Promise<ClubFinance> {
    const budget = await financialTransaction(db, (tx) => ensureClubBudget(tx, club.name));
    const contracts = await db.dreemyeconomy_contracts.findMany({ where: { clubId: club.uuid, ...activeContract() } });
    const loans = await db.dreemyeconomy_loans.findMany({
        where: { returnedAt: null, OR: [{ originClubId: club.uuid }, { borrowerClubId: club.uuid }] },
        orderBy: { endsAt: "asc" },
    });
    const committed = contracts.reduce((sum, c) => sum + c.weeklySalary, 0n);
    const season = await db.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } });
    const awards = await db.dreemyeconomy_salary_awards.findMany({
        where: { clubName: club.name, status: { in: ["active", "pending"] } },
    });
    const activeBonus = awards.filter((a) => a.status === "active").reduce((sum, a) => sum + a.amount, 0n);
    const pendingBonus = awards.filter((a) => a.status === "pending").reduce((sum, a) => sum + a.amount, 0n);
    const ledger = details
        ? await db.dreemyeconomy_ledger.findMany({
              where: { account: `club:${club.name}` },
              orderBy: { createdAt: "desc" },
              take: 8,
          })
        : [];
    return { budget, contracts, loans, committed, season, activeBonus, pendingBonus, ledger };
}

/** Propostas pendentes em que o usuário é jogador, proponente ou dono do clube vendedor. */
export async function pendingOffersFor(db: PrismaClient, userId: string, guildId: string | null) {
    const owned = await db.dreemyrp_clubs.findMany({ where: { ownerId: userId }, select: { uuid: true } });
    return db.dreemyeconomy_offers.findMany({
        where: {
            status: "pending",
            expiresAt: { gt: new Date() },
            OR: [
                { discordId: userId },
                { proposedBy: userId },
                { kind: { not: "release" }, sellerClubId: { in: owned.map((c) => c.uuid) } },
            ],
            AND: { OR: [{ guildId: null }, { guildId }] },
        },
        orderBy: { createdAt: "desc" },
        take: 25,
    });
}

// ---------- mutação ----------

/** Assume um clube vago e devolve o registro atualizado. */
export function claimVacantClub(db: PrismaClient, userId: string, name: string, guildId?: string | null): Promise<ServiceResult<ClubRef>> {
    return attempt(async () => {
        await claimClub(db, userId, name, guildId);
        return db.dreemyrp_clubs.findUniqueOrThrow({ where: { name }, select: { uuid: true, name: true, ownerId: true } });
    });
}

export function proposeOffer(
    db: PrismaClient,
    userId: string,
    targetId: string,
    weeklySalary: bigint,
    fee?: bigint,
    details?: Parameters<typeof proposeContract>[5],
) {
    return attempt(() => proposeContract(db, userId, targetId, weeklySalary, fee, details));
}

/** Aceita a proposta; devolve o aviso de desfecho produzido pela economia. */
export function acceptPendingOffer(
    db: PrismaClient,
    userId: string,
    offerId: string,
    guildId: string | null,
    syncRoles: (discordId: string) => Promise<boolean>,
    revision?: number,
): Promise<ServiceResult<string>> {
    return attempt(() => acceptOffer(db, userId, offerId, guildId, syncRoles, revision));
}

export function rejectPendingOffer(db: PrismaClient, userId: string, offerId: string, revision?: number, guildId?: string | null) {
    return attempt(() => rejectOffer(db, userId, offerId, revision, guildId));
}

export function negotiateOffer(...args: Parameters<typeof counterOffer>) {
    return attempt(() => counterOffer(...args));
}

export function offerById(db: PrismaClient, uuid: string) {
    return db.dreemyeconomy_offers.findUnique({ where: { uuid } });
}

/** Dono libera um jogador do próprio clube. */
export function releasePlayer(db: PrismaClient, ownerId: string, playerId: string, guildId: string | null): Promise<ServiceResult<void>> {
    return attempt(async () => {
        await leaveClub(db, ownerId, playerId, guildId);
    });
}

/** O próprio usuário sai do clube. */
export { marketOriginTerms, releasePayment };

export function leaveOwnClub(db: PrismaClient, userId: string, guildId: string | null, payment?: Parameters<typeof leaveClub>[4]) {
    return attempt(() => leaveClub(db, userId, undefined, guildId, payment));
}

export function transferOwnership(db: PrismaClient, ownerId: string, newOwnerId: string): Promise<ServiceResult<void>> {
    return attempt(async () => {
        await changeOwner(db, ownerId, newOwnerId);
    });
}
