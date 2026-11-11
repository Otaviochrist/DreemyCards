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
import {
    activeContract,
    annualContractEnd,
    contractEndAfterMonths,
    loanWages,
    offerApproval,
    TRANSFER_FEE_MAX,
    validContractInSeason,
    validateContractTerms,
    type MarketKind,
    type MarketTerms,
} from "./contractTerms";
import { processLoans, requireNoLoan } from "./loans";
import { assertFreeForMatch } from "../rp/participation";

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

type ContractDetails = {
    shirtNumber: number;
    guildId: string;
    channelId: string;
    clubId: string;
    kind?: MarketKind;
    releaseClause?: bigint | null;
    loanMonths?: number;
    borrowerShare?: number;
    sourceContractId?: string;
};

async function sourceContract(tx: Tx, playerId: string, clubId: string, at: Date, expectedId?: string | null) {
    const contract = await tx.dreemyeconomy_contracts.findFirst({
        where: { discordId: playerId, clubId, ...activeContract(at) },
    });
    if (!contract || (expectedId && contract.uuid !== expectedId)) throw new Error("O contrato de origem mudou ou já terminou.");
    return contract;
}

function loanEnd(at: Date, months: number | null | undefined, share: number | null | undefined, sourceEnd: Date | null) {
    if (months == null || !Number.isInteger(months) || months < 1 || months > 6) throw new Error("O empréstimo deve durar de 1 a 6 meses.");
    if (share == null || !Number.isInteger(share) || share < 0 || share > 100)
        throw new Error("Informe a parcela do clube de destino de 0% a 100%.");
    const end = contractEndAfterMonths(at, months);
    if (!sourceEnd || end > sourceEnd) throw new Error("O empréstimo precisa caber no prazo restante do contrato anual de origem.");
    return end;
}

async function checkTransferFunds(tx: Tx, buyer: string, fee: bigint) {
    if (fee < 0n || fee > TRANSFER_FEE_MAX) throw new Error("Taxa de transferência inválida.");
    if ((await ensureClubBudget(tx, buyer)).transferBalance < fee) throw new Error("Verba de transferências insuficiente.");
}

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
        await requireNoLoan(tx, playerId);
        const member = await membership(tx, playerId);
        const kind = details?.kind ?? (fee !== undefined ? "transfer" : "contract");
        const now = new Date();
        let amount = fee ?? 0n;
        let salary = weeklySalary;
        let sourceId: string | undefined;
        let seller = null;
        if (kind !== "contract") {
            if (!season.windowOpen) throw new Error("A janela de transferências está fechada.");
            if (!member || member.clubId === club.uuid) throw new Error("Escolha um jogador de outro clube.");
            seller = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: member.clubId } });
            if (!seller.ownerId || seller.ownerId === playerId) throw new Error("O clube de origem precisa ter outro jogador como dono.");
            if (kind === "loan" || kind === "release") {
                const contract = await sourceContract(tx, playerId, seller.uuid, now, details?.sourceContractId);
                sourceId = contract.uuid;
                if (kind === "loan") {
                    loanEnd(now, details?.loanMonths, details?.borrowerShare, contract.validUntil);
                    salary = contract.weeklySalary;
                } else {
                    if (!contract.releaseClause) throw new Error("O contrato atual não possui multa rescisória.");
                    amount = contract.releaseClause;
                }
            }
            await checkTransferFunds(tx, club.name, amount);
        } else if (member && member.clubId !== club.uuid) {
            const contract = await tx.dreemyeconomy_contracts.findFirst({
                where: { discordId: playerId, ...validContractInSeason(season.uuid, new Date()), endedAt: null },
            });
            if (contract) throw new Error("Jogador contratado em outro clube: use propor-transferencia.");
        }
        const committedSalary = kind === "loan" ? loanWages(salary, details!.borrowerShare!).borrower : salary;
        await checkWages(tx, club.uuid, playerId, committedSalary, season.uuid, now, Boolean(details));
        if (details) {
            validateContractTerms(salary, details.shirtNumber, details.releaseClause);
            await checkShirt(tx, club.uuid, playerId, details.shirtNumber);
        }
        const offer = await tx.dreemyeconomy_offers.create({
            data: {
                kind,
                seasonId: season.uuid,
                buyerClubId: club.uuid,
                sellerClubId: seller?.uuid,
                discordId: playerId,
                proposedBy: actorId,
                sellerOwnerId: seller?.ownerId,
                fee: amount,
                weeklySalary: salary,
                shirtNumber: details?.shirtNumber,
                releaseClause: details?.releaseClause,
                loanMonths: details?.loanMonths,
                borrowerShare: details?.borrowerShare,
                sourceContractId: sourceId,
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
            `Proposta para <@${playerId}> registrada. As partes envolvidas consultam os termos em /clube → Propostas. ID: ${offer.uuid}.`,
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
    changes?: Omit<MarketTerms, "salary" | "shirtNumber">,
) {
    return financialTransaction(db, async (tx) => {
        const offer = await pendingOffer(tx, offerId, revision, guildId);
        if (offer.shirtNumber == null) throw new Error("Esta proposta não aceita contrapropostas.");
        const season = await activeSeason(tx);
        if (season.uuid !== offer.seasonId) throw new Error("Esta proposta pertence a uma temporada encerrada.");
        const club = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: offer.buyerClubId } });
        if (club.ownerId !== offer.proposedBy) throw new Error("A gestão do clube mudou. Abra uma nova proposta.");
        if (offerApproval(offer, actorId) !== false || offer.proposedBy === offer.discordId)
            throw new Error("A contraproposta precisa vir de quem recebeu os últimos termos.");
        await requireNoLoan(tx, offer.discordId);
        if (offer.sellerClubId && !season.windowOpen) throw new Error("A janela de transferências está fechada.");
        if (offer.sellerClubId && offer.kind !== "release") {
            const seller = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: offer.sellerClubId } });
            if (seller.ownerId !== offer.sellerOwnerId) throw new Error("O dono vendedor mudou; crie outra proposta.");
        }
        const fee = offer.kind === "release" ? offer.fee : (changes?.fee ?? offer.fee);
        const releaseClause = changes?.releaseClause === undefined ? offer.releaseClause : changes.releaseClause;
        const loanMonths = changes?.loanMonths ?? offer.loanMonths;
        const borrowerShare = changes?.borrowerShare ?? offer.borrowerShare;
        const now = new Date();
        if (offer.kind === "loan") {
            const original = await sourceContract(tx, offer.discordId, offer.sellerClubId!, now, offer.sourceContractId);
            loanEnd(now, loanMonths, borrowerShare, original.validUntil);
            salary = original.weeklySalary;
        }
        validateContractTerms(salary, shirtNumber, releaseClause);
        if (
            salary === offer.weeklySalary &&
            shirtNumber === offer.shirtNumber &&
            fee === offer.fee &&
            releaseClause === offer.releaseClause &&
            loanMonths === offer.loanMonths &&
            borrowerShare === offer.borrowerShare
        )
            throw new Error("Altere pelo menos um termo para negociar.");
        if (offer.sellerClubId) await checkTransferFunds(tx, club.name, fee);
        const committedSalary = offer.kind === "loan" ? loanWages(salary, borrowerShare!).borrower : salary;
        await checkWages(tx, club.uuid, offer.discordId, committedSalary, season.uuid, now, true);
        await checkShirt(tx, club.uuid, offer.discordId, shirtNumber);
        const counter = await tx.dreemyeconomy_offers.update({
            where: { uuid: offerId },
            data: {
                weeklySalary: salary,
                shirtNumber,
                fee,
                releaseClause,
                loanMonths,
                borrowerShare,
                buyerAccepted: actorId === offer.proposedBy,
                playerAccepted: actorId === offer.discordId,
                sellerAccepted: actorId === offer.sellerOwnerId && offer.kind !== "release",
                counterBy: actorId,
                revision: { increment: 1 },
            },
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
        let buyerAccepted = offer.buyerAccepted ?? true;
        const seller = offer.sellerClubId ? await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: offer.sellerClubId } }) : null;
        const needsSeller = seller && offer.kind !== "release";
        if (needsSeller && seller.ownerId !== offer.sellerOwnerId) throw new Error("O dono vendedor mudou; crie outra proposta.");
        if (actorId === offer.discordId && actorId !== offer.counterBy) playerAccepted = true;
        else if (actorId === offer.proposedBy && !buyerAccepted) buyerAccepted = true;
        else if (needsSeller && actorId === seller.ownerId && actorId !== offer.counterBy) sellerAccepted = true;
        else if (!needsSeller && offer.counterBy === offer.discordId)
            throw new Error("Apenas o dono do clube pode aceitar esta contraproposta.");
        else throw new Error("Apenas as partes que receberam estes termos podem aceitar a proposta.");
        if (seller && !season.windowOpen) throw new Error("A janela de transferências está fechada.");
        if (!buyerAccepted || !playerAccepted || (needsSeller && !sellerAccepted)) {
            await tx.dreemyeconomy_offers.update({ where: { uuid: offerId }, data: { buyerAccepted, sellerAccepted, playerAccepted } });
            return { message: "Aceite registrado. Falta a confirmação da outra parte." };
        }
        const now = new Date();
        await requireNoLoan(tx, offer.discordId);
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
            const roster = await tx.dreemyrp_members.count({ where: { clubId: buyer.uuid, leftAt: null } });
            const reserved = await tx.dreemyeconomy_loans.count({ where: { originClubId: buyer.uuid, returnedAt: null } });
            if (roster + reserved >= CLUB_HUMANS_MAX) throw new Error("O clube comprador está cheio.");
        }
        let validUntil = offer.shirtNumber != null ? annualContractEnd(now) : undefined;
        let weeklySalary = offer.weeklySalary;
        let originWage = 0n;
        if (offer.kind === "loan" || offer.kind === "release") {
            if (!seller || !offer.sourceContractId) throw new Error("Contrato de origem inválido.");
            await assertFreeForMatch(tx, [offer.discordId]);
            const original = await sourceContract(tx, offer.discordId, seller.uuid, now, offer.sourceContractId);
            if (offer.kind === "loan") {
                validUntil = loanEnd(now, offer.loanMonths, offer.borrowerShare, original.validUntil);
                const split = loanWages(original.weeklySalary, offer.borrowerShare!);
                weeklySalary = split.borrower;
                originWage = split.origin;
            } else if (!original.releaseClause || original.releaseClause !== offer.fee) throw new Error("A multa do contrato mudou.");
        }
        await checkWages(tx, buyer.uuid, offer.discordId, weeklySalary, season.uuid, now, offer.shirtNumber != null);
        if (offer.shirtNumber != null) await checkShirt(tx, buyer.uuid, offer.discordId, offer.shirtNumber, now);
        if (seller) {
            const budget = await ensureClubBudget(tx, buyer.name);
            if (budget.transferBalance < offer.fee) throw new Error("A verba do comprador mudou: saldo insuficiente.");
            const tax = offer.kind === "release" ? 0n : (offer.fee * OPERATING_EXPENSE_PERCENT) / 100n;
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
        if (offer.kind !== "loan")
            await tx.dreemyeconomy_contracts.updateMany({
                where: { discordId: offer.discordId, ...activeContract(now) },
                data: { endedAt: now },
            });
        const changedClub = current?.clubId !== buyer.uuid;
        let memberId: string | undefined;
        if (changedClub) {
            await tx.dreemyrp_members.updateMany({ where: { discordId: offer.discordId, leftAt: null }, data: { leftAt: now } });
            const member = await tx.dreemyrp_members.create({
                data: { clubId: buyer.uuid, sheetId: sheet.uuid, discordId: offer.discordId },
            });
            memberId = member?.uuid;
            await queuePlayerRoles(tx, guildId, offer.discordId);
        }
        const contract = await tx.dreemyeconomy_contracts.create({
            data: {
                seasonId: season.uuid,
                clubId: buyer.uuid,
                discordId: offer.discordId,
                weeklySalary,
                shirtNumber: offer.shirtNumber,
                releaseClause: offer.kind === "loan" ? null : offer.releaseClause,
                validUntil,
                startedAt: now,
            },
        });
        if (offer.kind === "loan") {
            if (!memberId || !validUntil || !seller) throw new Error("Não foi possível registrar o empréstimo.");
            await tx.dreemyeconomy_loans.create({
                data: {
                    offerId,
                    discordId: offer.discordId,
                    sheetId: sheet.uuid,
                    originClubId: seller.uuid,
                    borrowerClubId: buyer.uuid,
                    borrowerMemberId: memberId,
                    borrowerContractId: contract.uuid,
                    originWage,
                    endsAt: validUntil,
                    channelId: offer.channelId,
                    guildId: offer.guildId,
                },
            });
        }
        await ensureWallet(tx, offer.discordId);
        await tx.dreemyeconomy_offers.update({
            where: { uuid: offerId },
            data: { status: "accepted", buyerAccepted, sellerAccepted, playerAccepted },
        });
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
            message:
                offer.kind === "loan"
                    ? "Empréstimo confirmado. O retorno ao clube de origem é automático."
                    : "Contrato aceito e vínculo atualizado. O primeiro pagamento vence na próxima segunda-feira da temporada.",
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
        if (![offer.discordId, offer.proposedBy, offer.kind !== "release" && seller && seller.ownerId].includes(actorId))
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

export async function marketOriginTerms(db: PrismaClient, discordId: string) {
    const member = await membership(db, discordId);
    if (!member) return null;
    return db.dreemyeconomy_contracts.findFirst({
        where: { discordId, clubId: member.clubId, ...activeContract() },
        select: { uuid: true, releaseClause: true, weeklySalary: true },
    });
}

export async function releasePayment(db: PrismaClient, discordId: string) {
    const contract = await marketOriginTerms(db, discordId);
    return contract?.releaseClause ? { contractId: contract.uuid, amount: contract.releaseClause } : null;
}

export async function leaveClub(
    db: PrismaClient,
    actorId: string,
    releasedPlayer?: string,
    guildId?: string | null,
    payment?: NonNullable<Awaited<ReturnType<typeof releasePayment>>>,
) {
    return financialTransaction(db, async (tx) => {
        const player = releasedPlayer ?? actorId;
        await requireNoLoan(tx, player);
        const member = await membership(tx, player);
        if (!member) throw new Error("Jogador sem clube.");
        const club = await tx.dreemyrp_clubs.findUniqueOrThrow({ where: { uuid: member.clubId } });
        if (club.ownerId === player) throw new Error("O dono precisa passar o cargo antes de sair.");
        if (releasedPlayer && club.ownerId !== actorId) throw new Error("Só o dono libera um jogador do próprio clube.");
        const now = new Date();
        if (!releasedPlayer) {
            const contract = await tx.dreemyeconomy_contracts.findFirst({
                where: { discordId: player, clubId: club.uuid, ...activeContract(now) },
            });
            if (payment) {
                if (!contract?.releaseClause || payment.contractId !== contract.uuid || payment.amount !== contract.releaseClause)
                    throw new Error("O contrato ou a multa mudou. Abra outra confirmação.");
                await assertFreeForMatch(tx, [player]);
                await ensureClubBudget(tx, club.name);
                await moveWallet(
                    tx,
                    player,
                    -payment.amount,
                    "clause.pay",
                    actorId,
                    { contractId: contract.uuid },
                    `clause.pay:${contract.uuid}`,
                );
                await tx.dreemyeconomy_clubs.update({
                    where: { clubName: club.name },
                    data: { transferBalance: { increment: payment.amount } },
                });
                await ledger(
                    tx,
                    "clause.receive",
                    `club:${club.name}`,
                    payment.amount,
                    actorId,
                    { contractId: contract.uuid },
                    `clause.receive:${contract.uuid}`,
                );
            } else if (contract) throw new Error("Você tem contrato ativo. Peça liberação ao dono ou negocie uma transferência.");
        }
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
        await requireNoLoan(tx, targetId);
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
        const loan = contract.validUntil && (await tx.dreemyeconomy_loans.findUnique({ where: { borrowerContractId: contract.uuid } }));
        const amount = contract.weeklySalary + (loan?.originWage ?? 0n);
        await moveWallet(
            tx,
            contract.discordId,
            amount,
            "salary",
            undefined,
            {
                seasonId: season.uuid,
                clubId: contract.clubId,
                contractId: contract.uuid,
                week: tick.toISOString(),
                ...(loan
                    ? {
                          originClubId: loan.originClubId,
                          originWage: loan.originWage.toString(),
                          borrowerWage: contract.weeklySalary.toString(),
                      }
                    : {}),
            },
            key,
        );
    }
    return tx.dreemyeconomy_seasons.update({
        where: { uuid: season.uuid },
        data: { nextPayrollAt: new Date(tick.getTime() + WEEK_MS) },
    });
}

export async function processPayroll(db: PrismaClient, now = new Date()): Promise<number> {
    await processLoans(db, now);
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
