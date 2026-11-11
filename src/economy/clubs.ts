import { queuePlayerRoles, ROLES_PENDING } from "../rp/playerRoles";
import { activateSalaryAwards, expireSalaryAwards } from "./salaryAwards";
import { SERIE_A_CLUBS } from "../config/serieA";
import { SERIE_A_STRENGTH } from "../config/clubStrength";
import { clubNotice, contractNotice } from "../competitions/communication";
import type { PrismaClient, dreemyeconomy_seasons } from "@prisma/client";
import { CLUB_HUMANS_MAX } from "../config/rp";
import {
    budgetForClub,
    nextPayrollDate,
    OFFER_TTL_MS,
    OPERATING_EXPENSE_PERCENT,
    OWNER_WAGE_PERCENT,
    WEEK_MS,
} from "../config/clubEconomy";
import { ensureWallet, financialTransaction, ledger, moveWallet, type Tx } from "./wallet";
import { activeContract, annualContractEnd, validContractInSeason, validateContractTerms } from "./contractTerms";

export async function ensureClubBudget(tx: Tx, clubName: string) {
    const existing = await tx.dreemyeconomy_clubs.findUnique({ where: { clubName } });
    if (existing) return existing;
    const budget = await tx.dreemyeconomy_clubs.create({ data: { clubName, ...budgetForClub(clubName) } });
    await ledger(tx, "club.initial", `club:${clubName}`, budget.transferBalance, undefined, {}, `club.initial:${clubName}`);
    return budget;
}

async function membership(tx: Tx, discordId: string) {
    return tx.dreemyrp_members.findFirst({ where: { discordId, leftAt: null }, orderBy: { joinedAt: "desc" } });
}

async function ownerClub(tx: Tx, ownerId: string) {
    const member = await membership(tx, ownerId);
    const club = member && (await tx.dreemyrp_clubs.findUnique({ where: { uuid: member.clubId } }));
    if (!club || club.ownerId !== ownerId) throw new Error("Só o dono do clube pode fazer isso.");
    return club;
}

async function activeSeason(tx: Tx) {
    const season = await tx.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } });
    if (!season) throw new Error("Não há temporada financeira aberta. A staff precisa abrir uma temporada.");
    return season;
}

export function validateWages(cap: bigint, committed: bigint, salary: bigint, isOwner: boolean): void {
    if (salary < 0n) throw new Error("Salário não pode ser negativo.");
    if (committed + salary > cap) throw new Error("O contrato ultrapassa o teto salarial semanal do clube.");
    if (isOwner && salary * 100n > cap * OWNER_WAGE_PERCENT) throw new Error("Salário do dono limitado a 40% do teto semanal.");
}

async function checkWages(tx: Tx, clubId: string, playerId: string, salary: bigint, seasonId: string, at = new Date(), annual = false) {
    const club = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: clubId } });
    const budget = await ensureClubBudget(tx, club.name);
    const total = await tx.dreemyeconomy_contracts.aggregate({
        where: { clubId, ...validContractInSeason(seasonId, at), endedAt: null, discordId: { not: playerId } },
        _sum: { weeklySalary: true },
    });
    validateWages(budget.weeklyWageCap, total._sum.weeklySalary ?? 0n, salary, club.ownerId === playerId);
    if (annual) {
        const annualTotal = await tx.dreemyeconomy_contracts.aggregate({
            where: { clubId, endedAt: null, validUntil: { gt: at }, discordId: { not: playerId } },
            _sum: { weeklySalary: true },
        });
        const baseCap = budgetForClub(club.name).weeklyWageCap;
        if ((annualTotal._sum.weeklySalary ?? 0n) + salary > baseCap)
            throw new Error("O contrato anual ultrapassa o teto salarial do clube sem os bônus da temporada.");
        validateWages(baseCap, annualTotal._sum.weeklySalary ?? 0n, salary, club.ownerId === playerId);
    }
}

async function checkShirt(tx: Tx, clubId: string, playerId: string, shirtNumber: number, at = new Date()) {
    const occupied = await tx.dreemyeconomy_contracts.findFirst({
        where: { ...activeContract(at), clubId, shirtNumber, discordId: { not: playerId } },
        select: { uuid: true },
    });
    if (occupied) throw new Error("Essa camisa já está em uso. Escolha outro número.");
}

export async function claimClub(db: PrismaClient, actorId: string, name: string, guildId?: string | null) {
    return financialTransaction(db, async (tx) => {
        const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId: actorId } });
        if (!sheet) throw new Error("Crie sua ficha no menu de `/ficha`.");
        if (await membership(tx, actorId)) throw new Error("Saia do clube atual antes de assumir outro.");
        const existing = await tx.dreemyrp_clubs.findUnique({ where: { name } });
        if (existing?.ownerId) throw new Error("Esse clube já tem dono.");
        const club = existing
            ? await tx.dreemyrp_clubs.update({ where: { uuid: existing.uuid }, data: { ownerId: actorId } })
            : await tx.dreemyrp_clubs.create({ data: { name, ownerId: actorId } });
        await tx.dreemyrp_members.create({ data: { clubId: club.uuid, sheetId: sheet.uuid, discordId: actorId, role: "owner" } });
        await ensureClubBudget(tx, name);
        await ensureWallet(tx, actorId);
        await ledger(tx, "club.claim", `club:${name}`, 0n, actorId);
        await queuePlayerRoles(tx, guildId, actorId);
        return club;
    });
}

type ContractDetails = { shirtNumber: number; guildId: string; channelId: string; clubId: string };

export async function proposeContract(
    db: PrismaClient,
    actorId: string,
    playerId: string,
    weeklySalary: bigint,
    fee?: bigint,
    details?: ContractDetails,
) {
    return financialTransaction(db, async (tx) => {
        const club = await ownerClub(tx, actorId);
        if (details && details.clubId !== club.uuid) throw new Error("Seu clube mudou. Prepare outra proposta.");
        const season = await activeSeason(tx);
        const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId: playerId } });
        if (!sheet || (details && !sheet.skillId)) throw new Error("O jogador precisa criar uma ficha.");
        const member = await membership(tx, playerId);
        const isTransfer = fee !== undefined;
        if (isTransfer) {
            if (fee < 0n) throw new Error("Taxa de transferência inválida.");
            if (!season.windowOpen) throw new Error("A janela de transferências está fechada.");
            if (!member || member.clubId === club.uuid) throw new Error("Escolha um jogador de outro clube.");
            const budget = await ensureClubBudget(tx, club.name);
            if (budget.transferBalance < fee) throw new Error("Verba de transferências insuficiente.");
        } else if (member && member.clubId !== club.uuid) {
            const contract = await tx.dreemyeconomy_contracts.findFirst({
                where: { discordId: playerId, ...validContractInSeason(season.uuid, new Date()), endedAt: null },
            });
            if (contract) throw new Error("Jogador contratado em outro clube: use propor-transferencia.");
        }
        await checkWages(tx, club.uuid, playerId, weeklySalary, season.uuid, new Date(), Boolean(details));
        if (details) {
            validateContractTerms(weeklySalary, details.shirtNumber);
            await checkShirt(tx, club.uuid, playerId, details.shirtNumber);
        }
        const seller = isTransfer ? await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: member!.clubId } }) : null;
        const offer = await tx.dreemyeconomy_offers.create({
            data: {
                kind: isTransfer ? "transfer" : "contract",
                seasonId: season.uuid,
                buyerClubId: club.uuid,
                sellerClubId: isTransfer ? member!.clubId : null,
                discordId: playerId,
                proposedBy: actorId,
                sellerOwnerId: seller?.ownerId,
                fee: fee ?? 0n,
                weeklySalary,
                shirtNumber: details?.shirtNumber,
                guildId: details?.guildId,
                channelId: details?.channelId,
                expiresAt: new Date(Date.now() + OFFER_TTL_MS),
            },
        });
        await contractNotice(tx, offer, club.name, "offered");
        await clubNotice(
            tx,
            [club.uuid, ...(seller ? [seller.uuid] : [])],
            `offer:${offer.uuid}`,
            `Proposta de ${isTransfer ? "transferência" : "contrato"} para <@${playerId}> registrada. Jogador e partes envolvidas consultam detalhes em /clube → Propostas. ID: ${offer.uuid}.`,
        );
        return offer;
    });
}

async function pendingOffer(tx: Tx, offerId: string, revision?: number, guildId?: string | null) {
    const offer = await tx.dreemyeconomy_offers.findUnique({ where: { uuid: offerId } });
    if (!offer || offer.status !== "pending" || offer.expiresAt <= new Date()) throw new Error("Proposta inválida, encerrada ou expirada.");
    if (offer.guildId && offer.guildId !== guildId) throw new Error("Esta proposta pertence a outro servidor.");
    if (revision !== undefined && offer.revision !== revision) throw new Error("Os termos mudaram. Abra a proposta mais recente.");
    return offer;
}

export async function counterOffer(
    db: PrismaClient,
    actorId: string,
    offerId: string,
    revision: number,
    guildId: string | null,
    salary: bigint,
    shirtNumber: number,
) {
    validateContractTerms(salary, shirtNumber);
    return financialTransaction(db, async (tx) => {
        const offer = await pendingOffer(tx, offerId, revision, guildId);
        if (offer.kind !== "contract" || offer.shirtNumber == null) throw new Error("Esta proposta não aceita contrapropostas.");
        const season = await activeSeason(tx);
        if (season.uuid !== offer.seasonId) throw new Error("Esta proposta pertence a uma temporada encerrada.");
        const club = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: offer.buyerClubId } });
        if (club.ownerId !== offer.proposedBy) throw new Error("A gestão do clube mudou. Abra uma nova proposta.");
        const nextActor = offer.counterBy === offer.discordId ? offer.proposedBy : offer.discordId;
        if (nextActor !== actorId || offer.proposedBy === offer.discordId)
            throw new Error("A contraproposta precisa vir de quem recebeu os últimos termos.");
        if (salary === offer.weeklySalary && shirtNumber === offer.shirtNumber)
            throw new Error("Altere o salário ou a camisa para negociar.");
        await checkWages(tx, club.uuid, offer.discordId, salary, season.uuid, new Date(), true);
        await checkShirt(tx, club.uuid, offer.discordId, shirtNumber);
        const counter = await tx.dreemyeconomy_offers.update({
            where: { uuid: offerId },
            data: { weeklySalary: salary, shirtNumber, counterBy: actorId, revision: { increment: 1 } },
        });
        await contractNotice(tx, counter, club.name, "countered");
        return counter;
    });
}

export async function acceptOffer(
    db: PrismaClient,
    actorId: string,
    offerId: string,
    guildId?: string | null,
    syncRoles?: (discordId: string) => Promise<boolean>,
    revision?: number,
) {
    const result = await financialTransaction(db, async (tx) => {
        const offer = await pendingOffer(tx, offerId, revision, guildId);
        const season = await activeSeason(tx);
        if (season.uuid !== offer.seasonId) throw new Error("Esta proposta pertence a uma temporada encerrada.");
        const buyer = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: offer.buyerClubId } });
        if (buyer.ownerId !== offer.proposedBy) throw new Error("O dono comprador mudou; crie outra proposta.");
        let sellerAccepted = offer.sellerAccepted;
        let playerAccepted = offer.playerAccepted;
        const seller = offer.sellerClubId ? await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: offer.sellerClubId } }) : null;
        if (seller && seller.ownerId !== offer.sellerOwnerId) throw new Error("O dono vendedor mudou; crie outra proposta.");
        if (offer.counterBy === offer.discordId) {
            if (actorId !== offer.proposedBy) throw new Error("Apenas o dono do clube pode aceitar esta contraproposta.");
            playerAccepted = true;
        } else if (actorId === offer.discordId) playerAccepted = true;
        else if (seller && actorId === seller.ownerId) sellerAccepted = true;
        else throw new Error("Apenas o jogador e o dono vendedor podem aceitar esta proposta.");
        if (offer.kind === "transfer" && !season.windowOpen) throw new Error("A janela de transferências está fechada.");
        if (!playerAccepted || (seller && !sellerAccepted)) {
            await tx.dreemyeconomy_offers.update({ where: { uuid: offerId }, data: { sellerAccepted, playerAccepted } });
            return { message: "Aceite registrado. Falta a confirmação da outra parte." };
        }
        const now = new Date();
        const sheet = await tx.dreemyrp_sheets.findUniqueOrThrow({ where: { discordId: offer.discordId } });
        const current = await membership(tx, offer.discordId);
        if (seller && current?.clubId !== seller.uuid) throw new Error("O jogador saiu do clube vendedor; proposta inválida.");
        if (current && current.clubId !== buyer.uuid) {
            const currentClub = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: current.clubId } });
            if (currentClub.ownerId === offer.discordId) throw new Error("O dono deve passar o cargo antes de mudar de clube.");
            if (
                !seller &&
                (await tx.dreemyeconomy_contracts.findFirst({
                    where: { discordId: offer.discordId, ...validContractInSeason(season.uuid, now), endedAt: null },
                }))
            ) {
                throw new Error("O jogador assinou em outro clube; negociação exige transferência.");
            }
        }
        if (current?.clubId !== buyer.uuid) {
            if ((await tx.dreemyrp_members.count({ where: { clubId: buyer.uuid, leftAt: null } })) >= CLUB_HUMANS_MAX)
                throw new Error("O clube comprador está cheio.");
        }
        await checkWages(tx, buyer.uuid, offer.discordId, offer.weeklySalary, season.uuid, now, offer.shirtNumber != null);
        if (offer.shirtNumber != null) await checkShirt(tx, buyer.uuid, offer.discordId, offer.shirtNumber, now);
        if (seller) {
            const budget = await ensureClubBudget(tx, buyer.name);
            if (budget.transferBalance < offer.fee) throw new Error("A verba do comprador mudou: saldo insuficiente.");
            const tax = (offer.fee * OPERATING_EXPENSE_PERCENT) / 100n;
            await ensureClubBudget(tx, seller.name);
            await tx.dreemyeconomy_clubs.update({ where: { clubName: buyer.name }, data: { transferBalance: { decrement: offer.fee } } });
            await tx.dreemyeconomy_clubs.update({
                where: { clubName: seller.name },
                data: {
                    transferBalance: { increment: offer.fee - tax },
                    expenseReserve: { increment: tax },
                },
            });
            await ledger(tx, "transfer.buy", `club:${buyer.name}`, -offer.fee, actorId, { offerId }, `transfer.buy:${offerId}`);
            await ledger(tx, "transfer.sell", `club:${seller.name}`, offer.fee - tax, actorId, { offerId }, `transfer.sell:${offerId}`);
            await ledger(tx, "expense.reserve", `reserve:${seller.name}`, tax, actorId, { offerId }, `expense.reserve:${offerId}`);
        }
        await tx.dreemyeconomy_contracts.updateMany({
            where: { discordId: offer.discordId, ...activeContract(now) },
            data: { endedAt: now },
        });
        const changedClub = current?.clubId !== buyer.uuid;
        if (changedClub) {
            await tx.dreemyrp_members.updateMany({ where: { discordId: offer.discordId, leftAt: null }, data: { leftAt: now } });
            await tx.dreemyrp_members.create({ data: { clubId: buyer.uuid, sheetId: sheet.uuid, discordId: offer.discordId } });
            await queuePlayerRoles(tx, guildId, offer.discordId);
        }
        const validUntil = offer.shirtNumber != null ? annualContractEnd(now) : undefined;
        await tx.dreemyeconomy_contracts.create({
            data: {
                seasonId: season.uuid,
                clubId: buyer.uuid,
                discordId: offer.discordId,
                weeklySalary: offer.weeklySalary,
                shirtNumber: offer.shirtNumber,
                validUntil,
                startedAt: now,
            },
        });
        await ensureWallet(tx, offer.discordId);
        await tx.dreemyeconomy_offers.update({ where: { uuid: offerId }, data: { status: "accepted", sellerAccepted, playerAccepted } });
        await contractNotice(tx, offer, buyer.name, "accepted", validUntil);
        await ledger(tx, "contract.accept", `club:${buyer.name}`, 0n, actorId, {
            offerId,
            playerId: offer.discordId,
            salary: offer.weeklySalary.toString(),
        });
        await clubNotice(
            tx,
            [buyer.uuid, ...(seller ? [seller.uuid] : [])],
            `accepted:${offerId}`,
            `Contrato de <@${offer.discordId}> com **${buyer.name}** confirmado. Detalhes financeiros disponíveis às partes e à staff.`,
        );
        return {
            message: "Contrato aceito e vínculo atualizado. O primeiro pagamento vence na próxima segunda-feira da temporada.",
            roleTarget: changedClub ? offer.discordId : undefined,
        };
    });
    if (result.roleTarget && syncRoles && !(await syncRoles(result.roleTarget))) return `${result.message} ${ROLES_PENDING}`;
    return result.message;
}

export async function rejectOffer(db: PrismaClient, actorId: string, offerId: string, revision?: number, guildId?: string | null) {
    return financialTransaction(db, async (tx) => {
        const offer = await pendingOffer(tx, offerId, revision, guildId);
        if (offer.guildId) {
            const club = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: offer.buyerClubId } });
            if (club.ownerId !== offer.proposedBy && actorId !== offer.discordId) throw new Error("A gestão do clube mudou.");
        }
        const seller = offer.sellerClubId && (await tx.dreemyrp_clubs.findUnique({ where: { uuid: offer.sellerClubId } }));
        if (![offer.discordId, offer.proposedBy, seller && seller.ownerId].includes(actorId))
            throw new Error("Você não participa desta proposta.");
        await tx.dreemyeconomy_offers.update({ where: { uuid: offerId }, data: { status: "rejected" } });
        await clubNotice(
            tx,
            [offer.buyerClubId, ...(offer.sellerClubId ? [offer.sellerClubId] : [])],
            `rejected:${offerId}`,
            `Proposta ${offerId} encerrada sem cobrança.`,
        );
    });
}

export async function leaveClub(db: PrismaClient, actorId: string, releasedPlayer?: string, guildId?: string | null) {
    return financialTransaction(db, async (tx) => {
        const player = releasedPlayer ?? actorId;
        const member = await membership(tx, player);
        if (!member) throw new Error("Jogador sem clube.");
        const club = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: member.clubId } });
        if (club.ownerId === player) throw new Error("O dono precisa passar o cargo antes de sair.");
        if (releasedPlayer && club.ownerId !== actorId) throw new Error("Só o dono libera um jogador do próprio clube.");
        if (!releasedPlayer && (await tx.dreemyeconomy_contracts.findFirst({ where: { discordId: player, ...activeContract() } }))) {
            throw new Error("Você tem contrato ativo. Peça liberação ao dono ou negocie uma transferência.");
        }
        const now = new Date();
        await tx.dreemyeconomy_contracts.updateMany({ where: { discordId: player, ...activeContract(now) }, data: { endedAt: now } });
        await tx.dreemyrp_members.update({ where: { uuid: member.uuid }, data: { leftAt: now } });
        await queuePlayerRoles(tx, guildId, player);
        await ledger(tx, "club.leave", `club:${club.name}`, 0n, actorId, { player });
        await clubNotice(tx, [club.uuid], `leave:${member.uuid}`, `Vínculo de <@${player}> com **${club.name}** encerrado.`);
    });
}

export async function changeOwner(db: PrismaClient, actorId: string, targetId: string) {
    return financialTransaction(db, async (tx) => {
        const club = await ownerClub(tx, actorId);
        const member = await membership(tx, targetId);
        if (member?.clubId !== club.uuid) throw new Error("O novo dono precisa ser membro do clube.");
        const budget = await ensureClubBudget(tx, club.name);
        const contract = await tx.dreemyeconomy_contracts.findFirst({
            where: { clubId: club.uuid, discordId: targetId, ...activeContract() },
        });
        validateWages(budget.weeklyWageCap, 0n, contract?.weeklySalary ?? 0n, true);
        if (contract?.validUntil) validateWages(budgetForClub(club.name).weeklyWageCap, 0n, contract.weeklySalary, true);
        await tx.dreemyrp_clubs.update({ where: { uuid: club.uuid }, data: { ownerId: targetId } });
        await tx.dreemyrp_members.updateMany({ where: { clubId: club.uuid, leftAt: null }, data: { role: "player" } });
        await tx.dreemyrp_members.update({ where: { uuid: member.uuid }, data: { role: "owner" } });
        await ledger(tx, "club.owner", `club:${club.name}`, 0n, actorId, { targetId });
        await clubNotice(tx, [club.uuid], `owner:${club.uuid}:${Date.now()}`, `<@${targetId}> assumiu a gestão de **${club.name}**.`);
    });
}

export async function openSeason(db: PrismaClient, actorId: string, name: string) {
    return financialTransaction(db, async (tx) => {
        if (await tx.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } })) throw new Error("Já existe temporada aberta.");
        const now = new Date();
        const season = await tx.dreemyeconomy_seasons.create({ data: { name, activeKey: "active", nextPayrollAt: nextPayrollDate(now) } });
        await activateSalaryAwards(tx, season.uuid, actorId);
        await ledger(tx, "season.open", "system", 0n, actorId, { seasonId: season.uuid, name });
        return season;
    });
}

/** Liquida uma semana e avança seu cursor na mesma transação que emite os salários. */
async function payrollTick(tx: Tx, season: dreemyeconomy_seasons) {
    const tick = season.nextPayrollAt;
    const contracts = await tx.dreemyeconomy_contracts.findMany({
        where: {
            startedAt: { lte: tick },
            ...validContractInSeason(season.uuid, tick),
            AND: { OR: [{ endedAt: null }, { endedAt: { gt: tick } }] },
        },
    });
    for (const contract of contracts) {
        const key = `payroll:${tick.toISOString()}:${contract.discordId}`;
        if (await tx.dreemyeconomy_ledger.findUnique({ where: { sourceKey: key } })) continue;
        const member = await tx.dreemyrp_members.findFirst({
            where: {
                clubId: contract.clubId,
                discordId: contract.discordId,
                joinedAt: { lte: tick },
                OR: [{ leftAt: null }, { leftAt: { gt: tick } }],
            },
        });
        if (!member) continue;
        await moveWallet(
            tx,
            contract.discordId,
            contract.weeklySalary,
            "salary",
            undefined,
            { seasonId: season.uuid, clubId: contract.clubId, contractId: contract.uuid, week: tick.toISOString() },
            key,
        );
    }
    return tx.dreemyeconomy_seasons.update({
        where: { uuid: season.uuid },
        data: { nextPayrollAt: new Date(tick.getTime() + WEEK_MS) },
    });
}

export async function processPayroll(db: PrismaClient, now = new Date()): Promise<number> {
    let runs = 0;
    for (;;) {
        const processed = await financialTransaction(
            db,
            async (tx) => {
                const season = await tx.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } });
                if (!season || season.nextPayrollAt > now) return false;
                await payrollTick(tx, season);
                return true;
            },
            120_000,
        );
        if (!processed) return runs;
        runs++;
    }
}

export async function closeSeason(db: PrismaClient, actorId: string, expectedId?: string) {
    const expected = expectedId ?? (await db.dreemyeconomy_seasons.findUnique({ where: { activeKey: "active" } }))?.uuid;
    if (!expected) throw new Error("Não há temporada financeira aberta.");
    await processPayroll(db);
    return financialTransaction(
        db,
        async (tx) => {
            let season = await activeSeason(tx);
            if (season.uuid !== expected) throw new Error("A temporada mudou; abra outra confirmação.");
            // O fechamento efetivo ocorre aqui. Uma virada semanal durante a recuperação anterior ainda é paga.
            const now = new Date();
            while (season.nextPayrollAt <= now) season = await payrollTick(tx, season);
            const closed = await tx.dreemyeconomy_seasons.update({
                where: { uuid: season.uuid },
                data: { activeKey: null, closedAt: now, windowOpen: false },
            });
            await tx.dreemyeconomy_contracts.updateMany({
                where: { seasonId: season.uuid, endedAt: null, validUntil: null },
                data: { endedAt: now },
            });
            await tx.dreemyeconomy_offers.updateMany({
                where: { seasonId: season.uuid, status: "pending" },
                data: { status: "cancelled" },
            });
            const budgets = await tx.dreemyeconomy_clubs.findMany({ where: { expenseReserve: { gt: 0n } } });
            for (const budget of budgets) {
                await ledger(tx, "expense.settle", `reserve:${budget.clubName}`, -budget.expenseReserve, actorId, {
                    seasonId: season.uuid,
                });
                await tx.dreemyeconomy_clubs.update({ where: { clubName: budget.clubName }, data: { expenseReserve: 0n } });
            }
            await expireSalaryAwards(tx, season.uuid, actorId);
            await ledger(tx, "season.close", "system", 0n, actorId, { seasonId: season.uuid });
            return closed;
        },
        120_000,
    );
}

export async function setTransferWindow(db: PrismaClient, actorId: string, open: boolean) {
    return financialTransaction(db, async (tx) => {
        const season = await activeSeason(tx);
        await tx.dreemyeconomy_seasons.update({ where: { uuid: season.uuid }, data: { windowOpen: open } });
        await ledger(tx, "window", "system", 0n, actorId, { seasonId: season.uuid, open });
    });
}

export async function grantClub(db: PrismaClient, actorId: string, clubName: string, amount: bigint, reason: string) {
    if (amount <= 0n || !reason.trim()) throw new Error("Informe valor positivo e motivo.");
    return financialTransaction(db, async (tx) => {
        if (!(await tx.dreemyrp_clubs.findUnique({ where: { name: clubName } }))) throw new Error("Clube não encontrado.");
        await ensureClubBudget(tx, clubName);
        await tx.dreemyeconomy_clubs.update({ where: { clubName }, data: { transferBalance: { increment: amount } } });
        await ledger(tx, "club.grant", `club:${clubName}`, amount, actorId, { reason });
    });
}

/** Idempotent: fill missing clubs without replacing owners or edited strengths. */
export async function ensureSerieAClubs(tx: Tx) {
    for (const name of SERIE_A_CLUBS)
        await tx.dreemyrp_clubs.upsert({
            where: { name },
            create: { name, ownerId: "", npcConst: SERIE_A_STRENGTH[name] },
            update: {},
        });
}
export async function initializeClubs(db: PrismaClient) {
    await financialTransaction(db, (tx) => ensureSerieAClubs(tx));
    for (const club of await db.dreemyrp_clubs.findMany()) await financialTransaction(db, (tx) => ensureClubBudget(tx, club.name));
}
