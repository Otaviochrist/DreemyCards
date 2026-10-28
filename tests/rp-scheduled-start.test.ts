import type DreemyClient from "../src/client";
import type { dreemyrp_fixtures } from "@prisma/client";
import { startScheduledMatch } from "../src/rp/scheduledMatch";
import { emptyDice, type StreetMatchState } from "../src/rp/types";

function setup() {
    const fixture = { uuid: "f", clubId: "club", status: "open", competition: "Liga", npcName: "Adversário", npcConst: 3, round: "1" };
    let persisted: StreetMatchState | null = null;
    const rows = [
        {
            uuid: "s",
            discordId: "a",
            position: "mc",
            dice: emptyDice(17),
            trained: [],
            fintas: 3,
            skillId: null,
            injuryGames: 0,
            officialStreak: 0,
        },
        {
            uuid: "r",
            discordId: "rest",
            position: "zag",
            dice: emptyDice(),
            trained: [],
            fintas: 3,
            skillId: null,
            injuryGames: 2,
            officialStreak: 0,
        },
    ];
    const tx = {
        $queryRaw: jest.fn(async () => [{ locked: 1 }]),
        dreemyrp_fixtures: {
            findUnique: jest.fn(async () => fixture),
            findFirst: jest.fn(async () => null),
            update: jest.fn(async ({ data }) => {
                Object.assign(fixture, data);
                return fixture;
            }),
        },
        dreemyrp_clubs: { findUnique: jest.fn(async () => ({ uuid: "club", name: "Clube", ownerId: "a" })) },
        dreemyrp_members: { findMany: jest.fn(async () => [{ discordId: "a" }, { discordId: "rest" }]) },
        dreemyrp_sheets: { findMany: jest.fn(async () => structuredClone(rows)), update: jest.fn(async () => rows[0]) },
        dreemyrp_street_matches: {
            findMany: jest.fn(async () => []),
            create: jest.fn(async ({ data }: { data: { state: StreetMatchState } }) => {
                persisted = data.state;
                return data;
            }),
        },
        dreemyrp_lives: { create: jest.fn(async () => ({ uuid: "legacy" })) },
    };
    const transaction = jest.fn(async (run) => run(tx));
    return {
        fixture: fixture as dreemyrp_fixtures,
        rows,
        tx,
        transaction,
        client: { prisma: { $transaction: transaction } } as unknown as DreemyClient,
        persisted: () => persisted,
    };
}
it("creates a scheduled game in the common engine with frozen sheets, NPCs, resting players and a legacy admin bridge", async () => {
    const h = setup();
    const match = await startScheduledMatch(h.client, h.fixture, "a", "g", "c");
    expect(match.state).toMatchObject({
        matchType: "street",
        guildId: "g",
        homePlayers: ["a"],
        awayPlayers: [],
        narration: { modes: { home: "manual", away: "automatic" } },
        clubFixture: { fixtureId: "f", resting: ["rest"], reward: true },
    });
    expect(match.state.npcRosters!.away).toHaveLength(7);
    expect(match.state.playerSheets!.a.dice.passe).toBe(17);
    h.rows[0].dice.passe = 12;
    expect(h.persisted()!.playerSheets!.a.dice.passe).toBe(17);
    expect(h.tx.dreemyrp_lives.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ state: expect.objectContaining({ bridgeStreetId: match.uuid }) }) }),
    );
    expect(h.tx.dreemyrp_fixtures.update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: "live", liveId: "legacy" } }));
    await expect(startScheduledMatch(h.client, h.fixture, "a", "g", "c")).rejects.toThrow("indisponível");
    expect(h.tx.dreemyrp_street_matches.create).toHaveBeenCalledTimes(1);
});
it("rejects an unauthorized captain before starting or applying fitness", async () => {
    const h = setup();
    await expect(startScheduledMatch(h.client, h.fixture, "intruder", "g", "c")).rejects.toThrow("capitão");
    expect(h.tx.dreemyrp_sheets.update).not.toHaveBeenCalled();
    expect(h.tx.dreemyrp_street_matches.create).not.toHaveBeenCalled();
});
it("rejects busy players before writing fitness or a second match", async () => {
    const h = setup();
    h.tx.dreemyrp_street_matches.findMany.mockResolvedValue([
        { uuid: "busy", status: "live", homePlayers: ["a"], awayPlayers: [], state: null },
    ] as never);
    await expect(startScheduledMatch(h.client, h.fixture, "a", "g", "c")).rejects.toThrow("já participa");
    expect(h.tx.dreemyrp_sheets.update).not.toHaveBeenCalled();
    expect(h.tx.dreemyrp_street_matches.create).not.toHaveBeenCalled();
});
