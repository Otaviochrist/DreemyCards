import { acceptOffer, closeSeason, counterOffer, openSeason, processPayroll, proposeContract } from "../src/economy/clubs";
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
