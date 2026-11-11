import type { PrismaClient } from "@prisma/client";
import { PLAYER_ROLE_GUILD } from "../src/config/playerRoles";
import { acceptOffer, claimClub, leaveClub } from "../src/economy/clubs";

function clubScenario(kind: "hire" | "transfer" | "renew") {
    const buyer = { uuid: "buyer", name: "Flamengo", ownerId: "buyer-owner" };
    const seller = { uuid: "seller", name: "Fluminense", ownerId: "seller-owner" };
    const offer = {
        kind,
        status: "pending",
        expiresAt: new Date(Date.now() + 60_000),
        seasonId: "season",
        buyerClubId: buyer.uuid,
        sellerClubId: kind === "transfer" ? seller.uuid : null,
        sellerOwnerId: seller.ownerId,
        sellerAccepted: false,
        playerAccepted: false,
        proposedBy: buyer.ownerId,
        discordId: "player",
        weeklySalary: 1n,
        fee: 10n,
    };
    const tx = {
        dreemyeconomy_loans: { findFirst: jest.fn().mockResolvedValue(null), count: jest.fn().mockResolvedValue(0) },
        dreemyrp_role_sync: { upsert: jest.fn() },
        dreemyrp_sheets: {
            findUnique: jest.fn().mockResolvedValue({ uuid: "sheet" }),
            findUniqueOrThrow: jest.fn().mockResolvedValue({ uuid: "sheet" }),
        },
        dreemyrp_members: {
            findFirst: jest
                .fn()
                .mockResolvedValue(kind === "hire" ? null : { uuid: "member", clubId: kind === "renew" ? buyer.uuid : seller.uuid }),
            create: jest.fn(),
            update: jest.fn(),
            updateMany: jest.fn(),
            count: jest.fn().mockResolvedValue(1),
        },
        dreemyrp_clubs: {
            findUnique: jest.fn().mockResolvedValue(seller),
            create: jest.fn().mockResolvedValue(buyer),
            findUniqueOrThrow: jest.fn(async ({ where }) => (where.uuid === buyer.uuid ? buyer : seller)),
        },
        dreemyeconomy_offers: { findUnique: jest.fn().mockResolvedValue(offer), update: jest.fn() },
        dreemyeconomy_seasons: { findUnique: jest.fn().mockResolvedValue({ uuid: "season", windowOpen: true }) },
        dreemyeconomy_clubs: { findUnique: jest.fn().mockResolvedValue({ weeklyWageCap: 100n, transferBalance: 100n }), update: jest.fn() },
        dreemyeconomy_contracts: {
            findFirst: jest.fn().mockResolvedValue(null),
            aggregate: jest.fn().mockResolvedValue({ _sum: {} }),
            create: jest.fn(),
            updateMany: jest.fn(),
        },
        dreemyeconomy_wallets: { findUnique: jest.fn().mockResolvedValue({}) },
        dreemyeconomy_ledger: { create: jest.fn() },
        dreemycompetitions_participants: { findMany: jest.fn().mockResolvedValue([]) },
        dreemycompetitions_editions: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const committed = jest.fn();
    const db = {
        $transaction: async (run: (value: typeof tx) => Promise<unknown>) => {
            const result = await run(tx);
            committed();
            return result;
        },
    } as unknown as PrismaClient;
    return { db, tx, offer, committed };
}

it.each(["hire", "transfer"] as const)("queues a completed %s and delivers after commit", async (kind) => {
    const { db, tx, offer, committed } = clubScenario(kind);
    const deliver = jest.fn(async () => {
        expect(committed).toHaveBeenCalled();
        return false;
    });
    if (kind === "transfer") {
        await acceptOffer(db, "player", "offer", PLAYER_ROLE_GUILD, deliver);
        expect(tx.dreemyrp_role_sync.upsert).not.toHaveBeenCalled();
        expect(deliver).not.toHaveBeenCalled();
        offer.playerAccepted = true;
        committed.mockClear();
    }
    const notice = await acceptOffer(db, kind === "transfer" ? "seller-owner" : "player", "offer", PLAYER_ROLE_GUILD, deliver);
    expect(tx.dreemyrp_role_sync.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { discordId: "player" } }));
    expect(deliver).toHaveBeenCalledWith("player");
    expect(notice).toContain("pendente");
});

it("does not queue a renewal in the same club", async () => {
    const { db, tx } = clubScenario("renew");
    const deliver = jest.fn();
    await acceptOffer(db, "player", "offer", PLAYER_ROLE_GUILD, deliver);
    expect(tx.dreemyrp_role_sync.upsert).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
});

it("queues the owner when claiming a club", async () => {
    const { db, tx } = clubScenario("hire");
    tx.dreemyrp_clubs.findUnique.mockResolvedValueOnce(null);
    await claimClub(db, "player", "Flamengo", PLAYER_ROLE_GUILD);
    expect(tx.dreemyrp_role_sync.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { discordId: "player" } }));
});

it.each(["leave", "release"])("queues the affected player after %s", async (action) => {
    const { db, tx } = clubScenario("transfer");
    await leaveClub(db, action === "leave" ? "player" : "seller-owner", action === "release" ? "player" : undefined, PLAYER_ROLE_GUILD);
    expect(tx.dreemyrp_role_sync.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { discordId: "player" } }));
});
