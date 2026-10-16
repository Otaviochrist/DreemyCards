import type { PrismaClient } from "@prisma/client";
import { SERIE_A_CLUBS } from "../src/config/serieA";
import { SERIE_A_STRENGTH } from "../src/config/clubStrength";
import { initializeClubs } from "../src/economy/clubs";
import { addParticipant, createEdition, preview, removeParticipant } from "../src/competitions/service";
import type { CompetitionFormat } from "../src/competitions/config";

type Club = { uuid: string; name: string; ownerId: string; npcConst: number };
type Team = {
    uuid: string;
    editionId: string;
    teamKey: string;
    name: string;
    clubId: string;
    npcConst: number;
    seed: number;
    group: number;
    entryStage: number;
};
type Edition = { uuid: string; guildId: string; name: string; season: string; format: string; status: string; config: unknown };
function database() {
    const clubs = new Map<string, Club>();
    const budgets = new Map<string, { clubName: string; transferBalance: bigint; weeklyWageCap: bigint }>();
    let editions: Edition[] = [],
        teams: Team[] = [];
    const games: { editionId: string; homeId: string; awayId: string; round: number }[] = [];
    const logs: unknown[] = [];
    const tx = {
        dreemyrp_clubs: {
            upsert: jest.fn(async ({ where, create }: { where: { name: string }; create: Omit<Club, "uuid"> }) => {
                if (!clubs.has(where.name)) clubs.set(where.name, { ...create, uuid: `club:${where.name}` });
                return clubs.get(where.name)!;
            }),
            findUniqueOrThrow: jest.fn(async ({ where }: { where: { name: string } }) => {
                if (!clubs.has(where.name)) throw new Error("Clube não encontrado");
                return clubs.get(where.name)!;
            }),
            findMany: jest.fn(async () => [...clubs.values()]),
        },
        dreemyeconomy_clubs: {
            findUnique: jest.fn(async ({ where }: { where: { clubName: string } }) => budgets.get(where.clubName) ?? null),
            create: jest.fn(async ({ data }: { data: { clubName: string; transferBalance: bigint; weeklyWageCap: bigint } }) => {
                budgets.set(data.clubName, data);
                return data;
            }),
        },
        dreemyeconomy_ledger: {
            create: jest.fn(async ({ data }: { data: unknown }) => {
                logs.push(data);
                return data;
            }),
        },
        dreemycompetitions_editions: {
            create: jest.fn(async ({ data }: { data: Omit<Edition, "uuid" | "status"> }) => {
                const e = { ...data, uuid: `edition:${editions.length}`, status: "draft" };
                editions.push(e);
                return e;
            }),
            findUnique: jest.fn(async ({ where }: { where: { uuid: string } }) => editions.find((e) => e.uuid === where.uuid) ?? null),
        },
        dreemycompetitions_participants: {
            create: jest.fn(async ({ data }: { data: Omit<Team, "uuid" | "group" | "entryStage"> }) => {
                const team = { ...data, uuid: `team:${teams.length}`, group: 0, entryStage: 0 };
                teams.push(team);
                return team;
            }),
            findMany: jest.fn(async ({ where }: { where: { editionId: string } }) => teams.filter((t) => t.editionId === where.editionId)),
            count: jest.fn(
                async ({ where }: { where: { editionId: string } }) => teams.filter((t) => t.editionId === where.editionId).length,
            ),
            findUnique: jest.fn(
                async ({ where }: { where: { editionId_teamKey: { editionId: string; teamKey: string } } }) =>
                    teams.find((t) => t.editionId === where.editionId_teamKey.editionId && t.teamKey === where.editionId_teamKey.teamKey) ??
                    null,
            ),
            upsert: jest.fn(
                async ({
                    where,
                    create,
                    update,
                }: {
                    where: { editionId_teamKey: { editionId: string; teamKey: string } };
                    create: Team;
                    update: Partial<Team>;
                }) => {
                    const old = teams.find(
                        (t) => t.editionId === where.editionId_teamKey.editionId && t.teamKey === where.editionId_teamKey.teamKey,
                    );
                    if (old) {
                        Object.assign(old, update);
                        return old;
                    }
                    teams.push(create);
                    return create;
                },
            ),
            update: jest.fn(async ({ where, data }: { where: { uuid: string }; data: Partial<Team> }) => {
                const team = teams.find((t) => t.uuid === where.uuid)!;
                Object.assign(team, data);
                return team;
            }),
            deleteMany: jest.fn(async ({ where }: { where: { uuid: string; editionId: string } }) => {
                teams = teams.filter((t) => t.uuid !== where.uuid || t.editionId !== where.editionId);
                return { count: 1 };
            }),
        },
        dreemycompetitions_npcs: {
            findUnique: jest.fn(async () => ({ uuid: "foreign", name: "Estrangeiro", crestUrl: "https://example.com/a.png" })),
        },
        dreemycompetitions_fixtures: {
            count: jest.fn(
                async ({ where }: { where: { editionId: string } }) => games.filter((g) => g.editionId === where.editionId).length,
            ),
            create: jest.fn(async ({ data }: { data: (typeof games)[number] }) => {
                games.push(data);
                return data;
            }),
            findMany: jest.fn(async ({ where }: { where: { editionId: string } }) => games.filter((g) => g.editionId === where.editionId)),
            deleteMany: jest.fn(async () => {
                games.splice(0);
                return { count: 0 };
            }),
        },
    };
    const db = {
        ...tx,
        $transaction: async (operation: (value: typeof tx) => Promise<unknown>) => {
            const saved = structuredClone({ clubs, budgets, editions, teams, games, logs });
            try {
                return await operation(tx);
            } catch (error) {
                clubs.clear();
                for (const [key, value] of saved.clubs) clubs.set(key, value);
                budgets.clear();
                for (const [key, value] of saved.budgets) budgets.set(key, value);
                editions = saved.editions;
                teams = saved.teams;
                games.splice(0, games.length, ...saved.games);
                logs.splice(0, logs.length, ...saved.logs);
                throw error;
            }
        },
    };
    return { db: db as unknown as PrismaClient, tx, clubs, budgets, games, logs, teams: () => teams, editions: () => editions };
}
const actor = { id: "staff", guildId: "guild", staff: true };
const data = {
    name: "Brasileirão",
    season: "2026",
    format: "league" as CompetitionFormat,
    channelId: "channel",
    preset: "brasileirao" as const,
};

it("covers the twenty distinct Série A clubs with initial strengths from zero to three", () => {
    expect(new Set(SERIE_A_CLUBS).size).toBe(20);
    expect(Object.keys(SERIE_A_STRENGTH).sort()).toEqual([...SERIE_A_CLUBS].sort());
    expect(Object.values(SERIE_A_STRENGTH).every((n) => Number.isInteger(n) && n >= 0 && n <= 3)).toBe(true);
});
it("bootstraps all clubs idempotently, preserving existing owners, strengths and balances", async () => {
    const h = database();
    h.clubs.set("Flamengo", { uuid: "existing", name: "Flamengo", ownerId: "owner", npcConst: 1 });
    h.budgets.set("Flamengo", { clubName: "Flamengo", transferBalance: 42n, weeklyWageCap: 60_000n });
    await initializeClubs(h.db);
    expect(h.clubs.size).toBe(20);
    expect(h.budgets.size).toBe(20);
    expect(h.clubs.get("Flamengo")).toMatchObject({ uuid: "existing", ownerId: "owner", npcConst: 1 });
    expect(h.clubs.get("Palmeiras")).toMatchObject({ ownerId: "", npcConst: 3 });
    const snapshot = structuredClone([...h.budgets.entries()]);
    const logs = h.logs.length;
    await initializeClubs(h.db);
    expect([...h.budgets.entries()]).toEqual(snapshot);
    expect(h.logs).toHaveLength(logs);
});
it("creates a Brasileirão draft linked to all twenty original clubs with default strength and two turns", async () => {
    const h = database();
    h.clubs.set("Flamengo", { uuid: "existing", name: "Flamengo", ownerId: "owner", npcConst: 1 });
    const edition = await createEdition(h.db, actor, data);
    expect(edition).toMatchObject({ status: "draft", format: "league", config: { preset: "brasileirao", turns: 2 } });
    expect(h.teams()).toHaveLength(20);
    expect(new Set(h.teams().map((t) => t.teamKey)).size).toBe(20);
    expect(h.teams().find((t) => t.name === "Flamengo")).toMatchObject({ clubId: "existing", npcConst: 3 });
    expect(h.clubs.get("Flamengo")?.ownerId).toBe("owner");
    expect(h.games).toHaveLength(0);
});
it.each(["league", "knockout", "groups"] as const)("keeps custom %s editions empty even when named Brasileirão", async (format) => {
    const h = database();
    const edition = await createEdition(h.db, actor, { ...data, format, preset: undefined });
    expect(h.teams()).toHaveLength(0);
    expect(h.clubs.size).toBe(0);
    expect(edition.config).toMatchObject({ turns: 1 });
});
it("requires staff and rejects an incompatible preset before creating anything", async () => {
    const h = database();
    await expect(createEdition(h.db, { ...actor, staff: false }, data)).rejects.toThrow("staff");
    await expect(createEdition(h.db, actor, { ...data, format: "knockout" })).rejects.toThrow("liga");
    expect(h.editions()).toHaveLength(0);
});
it("creates the edition and its teams in one transaction", async () => {
    const h = database();
    h.tx.dreemycompetitions_participants.create.mockRejectedValueOnce(new Error("insert failed"));
    await expect(createEdition(h.db, actor, data)).rejects.toThrow("insert failed");
    expect(h.editions()).toHaveLength(0);
    expect(h.teams()).toHaveLength(0);
    expect(h.clubs.size).toBe(0);
});
it("previews 380 games over 38 rounds with one home and away fixture per pair, without duplicating on repeat", async () => {
    const h = database();
    const edition = await createEdition(h.db, actor, data);
    const first = await preview(h.db, actor, edition.uuid);
    expect(first.games).toHaveLength(380);
    expect(new Set(first.games.map((g) => g.round)).size).toBe(38);
    for (const team of h.teams()) {
        expect(h.games.filter((g) => g.homeId === team.uuid)).toHaveLength(19);
        expect(h.games.filter((g) => g.awayId === team.uuid)).toHaveLength(19);
    }
    expect(new Set(h.games.map((g) => `${g.homeId}:${g.awayId}`)).size).toBe(380);
    expect((await preview(h.db, actor, edition.uuid)).games).toHaveLength(380);
});
it("lets staff edit strength in the draft without adding a twenty-first club", async () => {
    const h = database();
    const edition = await createEdition(h.db, actor, data);
    await preview(h.db, actor, edition.uuid);
    await addParticipant(h.db, actor, edition.uuid, "Flamengo", 2);
    expect(h.teams()).toHaveLength(20);
    expect(h.teams().find((t) => t.name === "Flamengo")?.npcConst).toBe(2);
    expect(h.games).toHaveLength(0);
    await expect(addParticipant(h.db, actor, edition.uuid, "npc:foreign", 1)).rejects.toThrow("20 clubes");
    await expect(removeParticipant(h.db, actor, edition.uuid, h.teams()[0].uuid)).rejects.toThrow("fixos");
    expect(h.teams()).toHaveLength(20);
});
