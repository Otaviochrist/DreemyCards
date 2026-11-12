import {
    acceptOffer,
    closeSeason,
    counterOffer,
    leaveClub,
    openSeason,
    processPayroll,
    proposeContract,
    releasePayment,
    setTransferWindow,
} from "../src/economy/clubs";
import { overdueLoans, processLoans } from "../src/economy/loans";
import { annualContractEnd } from "../src/economy/contractTerms";
import { contractNoticePayload, readContractNotice } from "../src/rp/clubOfferUi";
import { lifecycleHarness } from "./helpers/rpLifecycleHarness";

const terms = { shirtNumber: 18, guildId: "guild", channelId: "market", clubId: "club" };

function setup() {
    const h = lifecycleHarness();
    h.player("player");
    h.player("owner");
    h.seed("dreemyrp_clubs", { uuid: "club", name: "Fluminense", ownerId: "owner" });
    h.seed("dreemyrp_members", { clubId: "club", discordId: "owner", leftAt: null, joinedAt: new Date() });
    h.seed("dreemyeconomy_clubs", { clubName: "Fluminense", weeklyWageCap: 45_000n, transferBalance: 750_000n, expenseReserve: 0n });
    return { h, db: h.client().prisma };
}

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-01-06T12:00:00Z"));
});
afterEach(() => jest.useRealTimers());

it("revises terms and lets only the recipient accept the latest public proposal", async () => {
    const { h, db } = setup();
    await openSeason(db, "staff", "Temporada");
    const offer = await proposeContract(db, "owner", "player", 2_500n, undefined, terms);
    await expect(counterOffer(db, "outsider", offer.uuid, 0, terms.guildId, 3_000n, 10)).rejects.toThrow("quem recebeu");
    await expect(counterOffer(db, "player", offer.uuid, 0, "other-guild", 3_000n, 10)).rejects.toThrow("outro servidor");
    await counterOffer(db, "player", offer.uuid, 0, terms.guildId, 3_000n, 10);
    await expect(acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 0)).rejects.toThrow("termos mudaram");
    await expect(acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 1)).rejects.toThrow("Apenas o dono");
    await acceptOffer(db, "owner", offer.uuid, terms.guildId, undefined, 1);
    expect(h.rows("dreemyeconomy_contracts")).toMatchObject([
        { clubId: "club", discordId: "player", weeklySalary: 3_000n, shirtNumber: 10, validUntil: new Date("2027-01-06T12:00:00Z") },
    ]);
    expect(h.rows("dreemyrp_members").some((member) => member.discordId === "player" && member.clubId === "club")).toBe(true);
    const notices = h.rows("dreemycompetitions_outbox");
    expect(notices).toHaveLength(3);
    for (const row of notices) expect(row.channelId).toBe(terms.channelId);
    const counter = readContractNotice(notices[1]?.payload)!;
    const card = contractNoticePayload(counter, true);
    expect(card.embeds[0]?.toJSON().description).toContain("Contraproposta recebida");
    expect(card.embeds[0]?.toJSON().description).toContain("Camisa · 10");
    expect(card.embeds[0]?.toJSON().description).not.toContain("Verba");
    expect(card.components[0]?.toJSON().components).toHaveLength(3);
    expect(notices[2]?.payload).toMatchObject({ stage: "accepted", salary: "3000", shirtNumber: 10 });
});

it("revalidates jersey availability at acceptance and lets the same player renew it", async () => {
    const { h, db } = setup();
    const season = await openSeason(db, "staff", "Temporada");
    const offer = await proposeContract(db, "owner", "player", 2_500n, undefined, terms);
    const competing = h.seed("dreemyeconomy_contracts", {
        seasonId: season.uuid,
        clubId: terms.clubId,
        discordId: "other-player",
        shirtNumber: terms.shirtNumber,
        startedAt: new Date(),
        endedAt: null,
        validUntil: annualContractEnd(new Date()),
        weeklySalary: 2_500n,
    });
    await expect(acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 0)).rejects.toThrow("camisa já está em uso");
    h.patch("dreemyeconomy_contracts", competing, { endedAt: new Date() });
    await acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 0);
    const renewal = await proposeContract(db, "owner", "player", 4_000n, undefined, terms);
    await acceptOffer(db, "player", renewal.uuid, terms.guildId, undefined, 0);
    const playerContracts = h.rows("dreemyeconomy_contracts").filter((contract) => contract.discordId === "player");
    expect(playerContracts).toHaveLength(2);
    expect(playerContracts[0]?.endedAt).toEqual(new Date());
    expect(playerContracts[1]).toMatchObject({ endedAt: null, shirtNumber: 18, weeklySalary: 4_000n });
});

it("keeps annual contracts through financial seasons and stops payroll at the agreed expiry", async () => {
    const { h, db } = setup();
    const original = await openSeason(db, "staff", "Primeira");
    const offer = await proposeContract(db, "owner", "player", 2_500n, undefined, terms);
    await acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 0);
    await closeSeason(db, "staff", original.uuid);
    expect(h.rows("dreemyeconomy_contracts")[0]?.endedAt).toBeNull();
    const following = await openSeason(db, "staff", "Segunda");
    await processPayroll(db, following.nextPayrollAt);
    const salaries = () => h.rows("dreemyeconomy_ledger").filter((entry) => entry.kind === "salary");
    expect(salaries()).toHaveLength(1);
    const validUntil = new Date("2027-01-06T12:00:00Z");
    h.patch("dreemyeconomy_seasons", following.uuid, { nextPayrollAt: validUntil });
    await processPayroll(db, validUntil);
    expect(salaries()).toHaveLength(1);
    expect(annualContractEnd(new Date("2028-02-29T12:00:00Z"))).toEqual(new Date("2029-02-28T12:00:00Z"));
});

it("discards a missing or invalid public negotiation notice", () => {
    expect(readContractNotice(null)).toBeNull();
    expect(readContractNotice({ type: "club-contract", stage: "accepted", validUntil: "unknown" })).toBeNull();
});

async function market() {
    const { h, db } = setup();
    h.player("origin-owner");
    h.seed("dreemyrp_clubs", { uuid: "origin", name: "Palmeiras", ownerId: "origin-owner" });
    h.seed("dreemyrp_members", { clubId: "origin", discordId: "origin-owner", leftAt: null, joinedAt: new Date() });
    h.seed("dreemyeconomy_clubs", { clubName: "Palmeiras", weeklyWageCap: 60_000n, transferBalance: 1_000_000n, expenseReserve: 0n });
    const season = await openSeason(db, "staff", "Temporada");
    const hired = await proposeContract(db, "origin-owner", "player", 2_501n, undefined, {
        ...terms,
        clubId: "origin",
        releaseClause: 5_000n,
    });
    await acceptOffer(db, "player", hired.uuid, terms.guildId, undefined, 0);
    await setTransferWindow(db, "staff", true);
    return { h, db, season };
}

it("lets the player confirm a single release payment from their wallet", async () => {
    const { h, db } = await market();
    const payment = await releasePayment(db, "player");
    expect(payment?.amount).toBe(5_000n);
    await expect(leaveClub(db, "player", undefined, terms.guildId, { ...payment!, amount: 1n })).rejects.toThrow("multa mudou");
    await leaveClub(db, "player", undefined, terms.guildId, payment!);
    await expect(leaveClub(db, "player", undefined, terms.guildId, payment!)).rejects.toThrow("sem clube");
    expect(h.rows("dreemyeconomy_wallets")).toContainEqual(expect.objectContaining({ discordId: "player", balance: 5_000n }));
    expect(h.rows("dreemyeconomy_clubs")).toContainEqual(expect.objectContaining({ clubName: "Palmeiras", transferBalance: 1_005_000n }));
    expect(h.rows("dreemyrp_members").filter((member) => member.discordId === "player" && member.leftAt === null)).toHaveLength(0);
    expect(h.rows("dreemyeconomy_ledger").filter((entry) => entry.kind === "clause.pay")).toHaveLength(1);
});

it("lets the buying club pay the full clause with the player's acceptance", async () => {
    const { h, db } = await market();
    const offer = await proposeContract(db, "owner", "player", 4_000n, 1n, { ...terms, kind: "release" });
    expect(offer.fee).toBe(5_000n);
    await expect(acceptOffer(db, "origin-owner", offer.uuid, terms.guildId, undefined, 0)).rejects.toThrow("Apenas");
    await acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 0);
    expect(h.rows("dreemyeconomy_clubs")).toEqual(
        expect.arrayContaining([
            expect.objectContaining({ clubName: "Palmeiras", transferBalance: 1_005_000n, expenseReserve: 0n }),
            expect.objectContaining({ clubName: "Fluminense", transferBalance: 745_000n }),
        ]),
    );
    expect(h.rows("dreemyeconomy_wallets")).toContainEqual(expect.objectContaining({ discordId: "player", balance: 10_000n }));
    expect(h.rows("dreemyrp_members")).toContainEqual(expect.objectContaining({ clubId: "club", discordId: "player", leftAt: null }));
});

it("gets consent on the latest loan terms, splits pay and restores the original club once", async () => {
    const { h, db, season } = await market();
    const offer = await proposeContract(db, "owner", "player", 0n, 0n, { ...terms, kind: "loan", loanMonths: 2, borrowerShare: 70 });
    await counterOffer(db, "origin-owner", offer.uuid, 0, terms.guildId, 0n, terms.shirtNumber, { borrowerShare: 40 });
    await expect(acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 0)).rejects.toThrow("termos mudaram");
    await acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 1);
    expect(h.rows("dreemyeconomy_loans")).toHaveLength(0);
    await acceptOffer(db, "owner", offer.uuid, terms.guildId, undefined, 1);
    const [loan] = h.rows("dreemyeconomy_loans");
    const endsAt = new Date("2026-03-06T12:00:00Z");
    expect(loan).toMatchObject({ originClubId: "origin", borrowerClubId: "club", endsAt, originWage: 1_501n });
    await expect(leaveClub(db, "owner", "player", terms.guildId)).rejects.toThrow("emprestado");
    await processPayroll(db, season.nextPayrollAt);
    const salaries = h.rows("dreemyeconomy_ledger").filter((row) => row.kind === "salary");
    expect(salaries).toMatchObject([{ amount: 2_501n, details: { originWage: "1501", borrowerWage: "1000" } }]);
    await processLoans(db, endsAt);
    await processLoans(db, endsAt);
    const roster = h.rows("dreemyrp_members").filter((member) => member.discordId === "player" && member.leftAt === null);
    expect(roster).toMatchObject([{ clubId: "origin", joinedAt: endsAt }]);
    expect(h.rows("dreemyeconomy_ledger").filter((row) => row.kind === "loan.return")).toHaveLength(1);
});

it("keeps paying everyone else when one overdue loan is inconsistent (A-06)", async () => {
    const errors = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
        const { h, db } = await market();
        h.player("mate");
        const hired = await proposeContract(db, "origin-owner", "mate", 1_000n, undefined, { ...terms, shirtNumber: 7, clubId: "origin" });
        await acceptOffer(db, "mate", hired.uuid, terms.guildId, undefined, 0);
        const offer = await proposeContract(db, "owner", "player", 0n, 0n, { ...terms, kind: "loan", loanMonths: 2, borrowerShare: 40 });
        await acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 0);
        await acceptOffer(db, "origin-owner", offer.uuid, terms.guildId, undefined, 0);
        const [loan] = h.rows("dreemyeconomy_loans");
        // corrupção: o vínculo no clube de destino foi encerrado por fora do fluxo
        h.patch("dreemyrp_members", String(loan.borrowerMemberId), { leftAt: new Date("2026-02-01T00:00:00Z") });

        const after = new Date("2026-03-09T03:00:00Z");
        expect(await processPayroll(db, after)).toBeGreaterThan(0);
        expect(await processPayroll(db, after)).toBe(0);
        const paid = h.rows("dreemyeconomy_ledger").filter((row) => row.kind === "salary" && row.account === "user:mate");
        expect(paid.length).toBeGreaterThan(0);
        expect(h.rows("dreemyeconomy_loans")).toMatchObject([{ uuid: loan.uuid, returnedAt: null }]);

        // uma linha de log e uma de auditoria, mesmo com o agendador repetindo a cada ciclo
        const reports = errors.mock.calls.filter((call) => String(call[0]).includes(String(loan.uuid)));
        expect(reports).toHaveLength(1);
        expect(h.rows("dreemycards_audit").filter((row) => row.action === "loan.blocked")).toMatchObject([
            { actorId: "system", targetId: "player", details: { loanId: loan.uuid } },
        ]);
        expect(await overdueLoans(db, after)).toMatchObject([{ uuid: loan.uuid, discordId: "player" }]);

        // reparado o vínculo, o ciclo seguinte encerra o empréstimo
        h.patch("dreemyrp_members", String(loan.borrowerMemberId), { leftAt: null });
        expect(await processLoans(db, after)).toEqual([]);
        expect(h.rows("dreemyeconomy_loans")).toMatchObject([{ uuid: loan.uuid, returnedAt: loan.endsAt }]);
        expect(await overdueLoans(db, after)).toEqual([]);
    } finally {
        errors.mockRestore();
    }
});

it("still stops the payroll cycle on a database failure while returning loans", async () => {
    const { h, db } = await market();
    const offer = await proposeContract(db, "owner", "player", 0n, 0n, { ...terms, kind: "loan", loanMonths: 2, borrowerShare: 40 });
    await acceptOffer(db, "player", offer.uuid, terms.guildId, undefined, 0);
    await acceptOffer(db, "origin-owner", offer.uuid, terms.guildId, undefined, 0);
    h.failNext("dreemyrp_members.findUnique");
    const after = new Date("2026-03-09T03:00:00Z");
    await expect(processPayroll(db, after)).rejects.toThrow("Injected failure");
    expect(h.rows("dreemyeconomy_ledger").filter((row) => row.kind === "salary")).toHaveLength(0);
    expect(await processPayroll(db, after)).toBeGreaterThan(0);
    expect(h.rows("dreemyeconomy_loans")[0]?.returnedAt).not.toBeNull();
});
