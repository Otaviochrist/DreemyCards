import { PLAYER_ROLE_GUILD } from "../src/config/playerRoles";
import { Collection, type Guild } from "discord.js";
import type { PrismaClient } from "@prisma/client";
import type DreemyClient from "../src/client";
import { NATIONALITIES, nationalityByCode, sheetNationality } from "../src/config/nationalities";
import { RP_SKILLS } from "../src/config/rp";
import {
    availableNationalityPayload,
    countryRoleCount,
    createNationalSheet,
    CREATION_QUEUE_MAX,
    CREATION_QUEUE_WAIT_MS,
    NationalityError,
    OCCUPANCY_TTL_MS,
    resetNationalityOccupancy,
    retryNationalityRole,
    ROLE_RETRY_BASE_MS,
    ROLE_RETRY_MAX_ATTEMPTS,
    roleRetryDelayMs,
    startNationalityRoleRetry,
    nationalityMenuIds,
    nationalityPayload,
} from "../src/rp/nationality";

const brazil = nationalityByCode("BR")!;
const argentina = nationalityByCode("AR")!;
const input = {
    discordId: "player",
    name: "Jogador",
    gender: "homem" as const,
    position: "gk" as const,
    skillId: Object.keys(RP_SKILLS)[0],
};

function scenario(count: number, alreadyHasRole = false) {
    const selected = new Map([[argentina.roleId as string, {}]]);
    if (alreadyHasRole) selected.set(brazil.roleId, {});
    const member = {
        roles: { cache: selected, add: jest.fn().mockResolvedValue(undefined), remove: jest.fn().mockResolvedValue(undefined) },
    };
    const members = new Collection(
        Array.from(
            { length: count },
            (_, i) =>
                [
                    alreadyHasRole && i === 0 ? "player" : `member-${i}`,
                    { id: alreadyHasRole && i === 0 ? "player" : `member-${i}`, roles: { cache: new Map([[brazil.roleId, {}]]) } },
                ] as const,
        ),
    );
    const guild = {
        id: "guild",
        roles: { fetch: jest.fn().mockResolvedValue(new Map(NATIONALITIES.map((country) => [country.roleId, {}]))) },
        members: { list: jest.fn().mockResolvedValue(members), fetch: jest.fn().mockResolvedValue(member) },
    };
    const tx = {
        dreemyrp_role_sync: { upsert: jest.fn() },
        $queryRaw: jest.fn().mockResolvedValue([{ locked: true }]),
        $executeRaw: jest.fn().mockResolvedValue(1),
        dreemyrp_promise_rolls: { upsert: jest.fn().mockResolvedValue({ roll: 5, used: false }), update: jest.fn() },
        dreemyrp_influencers: { findUnique: jest.fn().mockResolvedValue(null) },
        dreemyrp_sheets: {
            findUnique: jest.fn().mockResolvedValue(null),
            findMany: jest.fn().mockResolvedValue([]),
            create: jest.fn().mockResolvedValue({ uuid: "sheet" }),
            update: jest.fn().mockResolvedValue({ uuid: "sheet" }),
        },
    };
    const db = {
        $transaction: jest.fn(async (operation: (value: typeof tx) => Promise<unknown>) => operation(tx)),
        $executeRaw: jest.fn().mockResolvedValue(1),
        $queryRaw: jest.fn().mockResolvedValue([]),
        dreemycards_audit: { create: jest.fn().mockResolvedValue({}) },
    };
    return { db: db as unknown as PrismaClient, guild: guild as unknown as Guild, rawGuild: guild, rawDb: db, tx, member };
}

/** Campos de entrega gravados em `stats` por uma chamada de $executeRaw (o JSON é o primeiro valor do SQL). */
function savedFields(mock: jest.Mock, call = 0): Record<string, unknown> {
    return JSON.parse(mock.mock.calls[call][1] as string) as Record<string, unknown>;
}

afterEach(() => {
    jest.restoreAllMocks();
    resetNationalityOccupancy();
});

it("offers exactly the 40 approved nationalities grouped by continent", () => {
    expect(NATIONALITIES).toHaveLength(40);
    expect(new Set(NATIONALITIES.map((country) => country.roleId)).size).toBe(40);
    expect(NATIONALITIES.map((country) => country.name)).not.toContain("Internacional");
    const menus = nationalityPayload(nationalityMenuIds(), NATIONALITIES).components.map((row) => row.components[0].toJSON());
    expect(menus.map((menu) => menu.placeholder)).toEqual(["África", "América", "Ásia", "Europa", "Oceania"]);
    expect(menus.map((menu) => menu.options.length)).toEqual([8, 10, 5, 16, 1]);
    expect(menus.flatMap((menu) => menu.options.map((option) => option.value)).sort()).toEqual(
        NATIONALITIES.map((country) => country.code).sort(),
    );
    expect(sheetNationality({ nationality: "BR" })).toBe(brazil);
    expect(sheetNationality({ nationality: "invalid" })).toBeUndefined();
});

it("hides full countries and empty continents but keeps a player's existing role available", async () => {
    const ids = nationalityMenuIds();
    const s = scenario(25, true);
    s.rawGuild.roles.fetch.mockResolvedValue(new Map([[brazil.roleId, {}]]));
    const full = await availableNationalityPayload(s.guild, "other", ids);
    expect(full.components).toHaveLength(0);
    expect(full.embeds[0].data.description).toContain("lotadas");
    const available = await availableNationalityPayload(s.guild, "player", ids);
    expect(available.components.map((row) => row.components[0].toJSON().placeholder)).toEqual(["América"]);
    // o retrato das vagas vale por alguns segundos: a segunda abertura não lista os membros de novo
    expect(s.rawGuild.members.list).toHaveBeenCalledTimes(1);
});

it("counts all REST pages rather than a partial cached list", async () => {
    const s = scenario(0);
    const page = new Collection(
        Array.from(
            { length: 1000 },
            (_, i) => [`${i + 1}`, { id: `${i + 1}`, roles: { cache: new Map(i < 24 ? [[brazil.roleId, {}]] : []) } }] as const,
        ),
    );
    const last = new Collection([["1001", { id: "1001", roles: { cache: new Map([[brazil.roleId, {}]]) } }]]);
    s.rawGuild.members.list.mockResolvedValueOnce(page).mockResolvedValueOnce(last);
    expect((await countryRoleCount(s.guild, brazil.roleId)).count).toBe(25);
    expect(s.rawGuild.members.list).toHaveBeenLastCalledWith({ after: "1000", cache: false, limit: 1000 });
});

it("blocks the 26th role holder even though those members have no sheets", async () => {
    const s = scenario(25);
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("lotada (25/25)");
    expect(s.tx.dreemyrp_sheets.create).not.toHaveBeenCalled();
    expect(s.member.roles.add).not.toHaveBeenCalled();
});

it("allows the 25th holder and removes only previous nationality roles", async () => {
    const s = scenario(24);
    const result = await createNationalSheet(s.db, s.guild, brazil, input);
    expect(result.rolePending).toBe(false);
    expect(s.tx.dreemyrp_sheets.create).toHaveBeenCalledWith(
        expect.objectContaining({
            data: expect.objectContaining({
                stats: expect.objectContaining({ playerName: "Jogador", nationality: "BR", nationalityGuildId: "guild" }),
            }),
        }),
    );
    expect(s.member.roles.add).toHaveBeenCalledWith(brazil.roleId, expect.any(String));
    expect(s.member.roles.remove).toHaveBeenCalledWith(argentina.roleId, expect.any(String));
});

it("queues sheet role delivery before the creation transaction commits", async () => {
    const s = scenario(0);
    s.rawGuild.id = PLAYER_ROLE_GUILD;
    s.rawDb.$transaction.mockImplementationOnce(async (run) => {
        const sheet = await run(s.tx);
        expect(s.tx.dreemyrp_role_sync.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { discordId: input.discordId } }));
        expect(s.member.roles.add).not.toHaveBeenCalled();
        return sheet;
    });
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).resolves.toMatchObject({ rolePending: false });
});

it("does not count the applicant twice when they already hold the selected role", async () => {
    const s = scenario(25, true);
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).resolves.toMatchObject({ rolePending: false });
});

it("keeps the saved nationality pending when the role cannot be granted", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const s = scenario(24);
    s.member.roles.add.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { status: 403 }));
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).resolves.toMatchObject({ rolePending: true });
    expect(s.tx.dreemyrp_sheets.create).toHaveBeenCalled();
    expect(s.member.roles.remove).not.toHaveBeenCalled();
    expect(s.tx.dreemyrp_sheets.update).not.toHaveBeenCalled();
    expect(savedFields(s.rawDb.$executeRaw)).toMatchObject({ nationalityRoleDeliveryState: "failed", nationalityRolePending: true });
});

it("does not create a sheet if a full member count cannot be fetched", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const s = scenario(0);
    s.rawGuild.members.list.mockRejectedValueOnce(new Error("Missing privileged intent"));
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("conferir as vagas");
    expect(s.tx.dreemyrp_sheets.create).not.toHaveBeenCalled();
});

it("explains the Portal setting when Discord forbids member listing", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const s = scenario(0);
    s.rawGuild.members.list.mockRejectedValueOnce(Object.assign(new Error("Missing Access"), { status: 403 }));
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("Server Members Intent");
    expect(s.tx.dreemyrp_sheets.create).not.toHaveBeenCalled();
});

describe("surto de criação de fichas (A-09)", () => {
    it("waits for its turn on the guild capacity lock instead of refusing", async () => {
        const s = scenario(24);
        await createNationalSheet(s.db, s.guild, brazil, input);
        const statements = s.tx.$queryRaw.mock.calls.map((call) => (call[0] as string[]).join("?"));
        expect(statements.some((sql) => sql.includes("lock_timeout"))).toBe(true);
        expect(statements.some((sql) => sql.includes("pg_advisory_xact_lock("))).toBe(true);
        expect(statements.some((sql) => sql.includes("pg_try_advisory_xact_lock"))).toBe(false);
    });

    it.each([
        [
            "lock_timeout do PostgreSQL",
            Object.assign(new Error("Raw query failed. Code: `55P03`. Message: `canceling statement due to lock timeout`"), {
                code: "P2010",
                meta: { code: "55P03" },
            }),
        ],
        [
            "transação sem conexão disponível",
            Object.assign(new Error("Unable to start a transaction in the given time."), { code: "P2028" }),
        ],
    ])("asks to try again when the wait runs out: %s", async (_name, failure) => {
        const s = scenario(24);
        s.rawDb.$transaction.mockRejectedValueOnce(failure);
        const attempt = createNationalSheet(s.db, s.guild, brazil, input);
        await expect(attempt).rejects.toBeInstanceOf(NationalityError);
        await expect(attempt).rejects.toThrow("Muitas fichas");
        expect(s.member.roles.add).not.toHaveBeenCalled();
    });

    it("never calls Discord while the database transaction is open", async () => {
        const s = scenario(24);
        let open = false;
        s.rawDb.$transaction.mockImplementationOnce(async (operation) => {
            open = true;
            try {
                return await operation(s.tx);
            } finally {
                open = false;
            }
        });
        const outside = async () => {
            expect(open).toBe(false);
            return new Map(NATIONALITIES.map((country) => [country.roleId, {}]));
        };
        s.rawGuild.roles.fetch.mockImplementation(outside);
        const members = await s.rawGuild.members.list();
        s.rawGuild.members.list.mockClear();
        s.rawGuild.members.list.mockImplementation(async () => {
            expect(open).toBe(false);
            return members;
        });
        await expect(createNationalSheet(s.db, s.guild, brazil, input)).resolves.toMatchObject({ rolePending: false });
        expect(s.rawGuild.members.list).toHaveBeenCalledTimes(1);
    });

    it("lets ten simultaneous confirmations share one member listing", async () => {
        const s = scenario(0);
        const results = await Promise.all(
            Array.from({ length: 10 }, (_, i) => createNationalSheet(s.db, s.guild, brazil, { ...input, discordId: `new-${i}` })),
        );
        expect(results.every((result) => result.rolePending === false)).toBe(true);
        expect(s.rawGuild.members.list).toHaveBeenCalledTimes(1);
        expect(s.rawGuild.roles.fetch).toHaveBeenCalledTimes(1);
        expect(s.tx.dreemyrp_sheets.create).toHaveBeenCalledTimes(10);
    });

    /** Transação simulada que demora e registra quantas rodam ao mesmo tempo. */
    function slowTransactions(s: ReturnType<typeof scenario>, ms: number) {
        const stats = { running: 0, peak: 0, order: [] as string[] };
        s.rawDb.$transaction.mockImplementation(async (operation) => {
            stats.peak = Math.max(stats.peak, ++stats.running);
            try {
                await new Promise((resolve) => setTimeout(resolve, ms));
                return await operation(s.tx);
            } finally {
                stats.running--;
            }
        });
        s.tx.dreemyrp_sheets.create.mockImplementation(async ({ data }: { data: { discordId: string } }) => {
            stats.order.push(data.discordId);
            return { uuid: `sheet-${data.discordId}` };
        });
        return stats;
    }

    it("opens one transaction at a time per country, in arrival order", async () => {
        const s = scenario(0);
        const stats = slowTransactions(s, 5);
        const ids = Array.from({ length: 6 }, (_, i) => `queued-${i}`);
        await Promise.all(ids.map((discordId) => createNationalSheet(s.db, s.guild, brazil, { ...input, discordId })));
        expect(stats.peak).toBe(1);
        expect(stats.order).toEqual(ids);
    });

    it("does not make different countries wait for each other", async () => {
        const s = scenario(0);
        const stats = slowTransactions(s, 20);
        await Promise.all([
            createNationalSheet(s.db, s.guild, brazil, { ...input, discordId: "br" }),
            createNationalSheet(s.db, s.guild, argentina, { ...input, discordId: "ar" }),
        ]);
        expect(stats.peak).toBe(2);
    });

    it("gives up after the queue wait without holding back whoever comes next", async () => {
        jest.useFakeTimers();
        try {
            const s = scenario(0);
            let finishFirst!: () => void;
            s.rawDb.$transaction.mockImplementationOnce(async (operation) => {
                await new Promise<void>((resolve) => (finishFirst = resolve));
                return operation(s.tx);
            });
            const first = createNationalSheet(s.db, s.guild, brazil, { ...input, discordId: "first" });
            const second = createNationalSheet(s.db, s.guild, brazil, { ...input, discordId: "second" });
            const refused = expect(second).rejects.toThrow("Muitas fichas");
            await jest.advanceTimersByTimeAsync(CREATION_QUEUE_WAIT_MS + 1);
            await refused;
            const third = createNationalSheet(s.db, s.guild, brazil, { ...input, discordId: "third" });
            finishFirst();
            await expect(first).resolves.toMatchObject({ rolePending: false });
            await expect(third).resolves.toMatchObject({ rolePending: false });
            expect(s.rawDb.$transaction).toHaveBeenCalledTimes(2); // a segunda nunca abriu transação
        } finally {
            jest.useRealTimers();
        }
    });

    it("refuses at once when the queue is already at its cap", async () => {
        const s = scenario(0);
        let finish!: () => void;
        s.rawDb.$transaction.mockImplementationOnce(async (operation) => {
            await new Promise<void>((resolve) => (finish = resolve));
            return operation(s.tx);
        });
        const queued = Array.from({ length: CREATION_QUEUE_MAX }, (_, i) =>
            createNationalSheet(s.db, s.guild, brazil, { ...input, discordId: `cap-${i}` }),
        );
        await new Promise((resolve) => setImmediate(resolve));
        await expect(createNationalSheet(s.db, s.guild, brazil, { ...input, discordId: "overflow" })).rejects.toThrow("Muitas fichas");
        finish();
        await expect(Promise.all(queued)).resolves.toHaveLength(CREATION_QUEUE_MAX);
    });

    it("lists members again once the snapshot expires", async () => {
        jest.useFakeTimers();
        try {
            const s = scenario(0);
            await createNationalSheet(s.db, s.guild, brazil, input);
            jest.advanceTimersByTime(OCCUPANCY_TTL_MS + 1);
            await createNationalSheet(s.db, s.guild, brazil, { ...input, discordId: "later" });
            expect(s.rawGuild.members.list).toHaveBeenCalledTimes(2);
        } finally {
            jest.useRealTimers();
        }
    });

    it("does not keep a failed Discord lookup in the snapshot", async () => {
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        const s = scenario(0);
        s.rawGuild.members.list.mockRejectedValueOnce(new Error("timeout"));
        await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("conferir as vagas");
        await expect(createNationalSheet(s.db, s.guild, brazil, input)).resolves.toMatchObject({ rolePending: false });
    });

    it("counts roles delivered after the snapshot, so a stale count cannot exceed the limit", async () => {
        const s = scenario(24);
        // outra ficha recebeu o cargo depois do retrato: o Discord ainda mostra 24, o banco sabe do 25º
        s.tx.dreemyrp_sheets.findMany.mockResolvedValueOnce([
            { discordId: "just-delivered", stats: { nationalityRoleDeliveryState: "done", nationalityRoleDeliveredAt: Date.now() } },
        ]);
        await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("lotada (25/25)");
        expect(s.tx.dreemyrp_sheets.create).not.toHaveBeenCalled();
        const where = JSON.stringify(s.tx.dreemyrp_sheets.findMany.mock.calls[0][0].where);
        expect(where).toContain("nationalityRoleDeliveredAt");
    });

    it("stamps the delivery time only when the role was actually granted", async () => {
        jest.spyOn(console, "error").mockImplementation(() => undefined);
        const granted = scenario(24);
        await createNationalSheet(granted.db, granted.guild, brazil, input);
        expect(savedFields(granted.rawDb.$executeRaw)).toMatchObject({
            nationalityRoleDeliveryState: "done",
            nationalityRolePending: false,
            nationalityRoleDeliveredAt: expect.any(Number),
        });

        resetNationalityOccupancy();
        const refused = scenario(24);
        refused.member.roles.add.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { status: 403 }));
        await createNationalSheet(refused.db, refused.guild, brazil, input);
        const fields = savedFields(refused.rawDb.$executeRaw);
        expect(fields).toMatchObject({ nationalityRoleDeliveryState: "failed", nationalityRolePending: true });
        expect(fields).not.toHaveProperty("nationalityRoleDeliveredAt");
    });
});

it("prevents replacing the nationality of an existing incomplete sheet", async () => {
    const s = scenario(0);
    s.tx.dreemyrp_sheets.findUnique.mockResolvedValueOnce({ uuid: "old", skillId: null, stats: { nationality: "AR" } });
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("não pode ser alterada");
    expect(s.tx.dreemyrp_sheets.update).not.toHaveBeenCalled();
});

it("commits the sheet before granting the role and keeps it if delivery-state persistence fails", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const s = scenario(24);
    let committed = false;
    s.rawDb.$transaction.mockImplementationOnce(async (operation) => {
        const result = await operation(s.tx);
        committed = true;
        return result;
    });
    s.member.roles.add.mockImplementationOnce(async () => {
        expect(committed).toBe(true);
    });
    s.rawDb.$executeRaw.mockRejectedValueOnce(new Error("database disconnected after delivery"));
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).resolves.toMatchObject({ rolePending: true });
    expect(committed).toBe(true);
    expect(s.tx.dreemyrp_sheets.create).toHaveBeenCalled();
});

it("does not grant any role when saving the sheet transaction fails", async () => {
    const s = scenario(24);
    s.rawDb.$transaction.mockRejectedValueOnce(new Error("commit failed"));
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("commit failed");
    expect(s.member.roles.add).not.toHaveBeenCalled();
});

it("reserves the last slot while another saved sheet is still receiving its role", async () => {
    const s = scenario(24);
    s.tx.dreemyrp_sheets.findMany.mockResolvedValueOnce([{ discordId: "other-player" }]);
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("entregas de cargo em andamento");
    expect(s.tx.dreemyrp_sheets.create).not.toHaveBeenCalled();
    expect(s.member.roles.add).not.toHaveBeenCalled();
});

it("does not count a delivery reservation twice if that member already holds the role", async () => {
    const s = scenario(24);
    s.tx.dreemyrp_sheets.findMany.mockResolvedValueOnce([{ discordId: "member-0" }]);
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).resolves.toMatchObject({ rolePending: false });
});

it("leaves an uncertain delivery reserved when Discord's response is lost", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const s = scenario(24);
    s.member.roles.add.mockRejectedValueOnce(new Error("network disconnected"));
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).resolves.toMatchObject({ rolePending: true });
    expect(savedFields(s.rawDb.$executeRaw)).toMatchObject({ nationalityRoleDeliveryState: "uncertain", nationalityRolePending: true });
});

describe("nova tentativa do cargo pendente (A-10)", () => {
    const pending = (state: string, extra: Record<string, unknown> = {}) => ({
        uuid: "sheet",
        discordId: "player",
        stats: {
            nationality: "BR",
            nationalityGuildId: "guild",
            nationalityRolePending: true,
            nationalityRoleDeliveryId: "delivery",
            nationalityRoleDeliveryState: state,
            nationalityRoleAttempts: 1,
            ...extra,
        },
    });
    const clientOf = (s: ReturnType<typeof scenario>) =>
        ({ prisma: s.db, guilds: { cache: new Map([["guild", s.guild]]) } }) as unknown as DreemyClient;

    beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => undefined));

    it("schedules the first automatic retry when creation cannot deliver the role", async () => {
        const s = scenario(24);
        s.member.roles.add.mockRejectedValueOnce(new Error("network disconnected"));
        const before = Date.now();
        await createNationalSheet(s.db, s.guild, brazil, input);
        const fields = savedFields(s.rawDb.$executeRaw);
        expect(fields.nationalityRoleAttempts).toBe(1);
        expect(fields.nationalityRoleRetryAt).toBeGreaterThanOrEqual(before + ROLE_RETRY_BASE_MS);
    });

    it("delivers an uncertain role on the next cycle without reserving the slot again", async () => {
        const s = scenario(24);
        await expect(retryNationalityRole(clientOf(s), pending("uncertain"))).resolves.toBe("done");
        expect(s.member.roles.add).toHaveBeenCalledWith(brazil.roleId, expect.any(String));
        expect(s.rawDb.$transaction).not.toHaveBeenCalled();
        expect(savedFields(s.rawDb.$executeRaw)).toMatchObject({
            nationalityRolePending: false,
            nationalityRoleDeliveryState: "done",
            nationalityRoleDeliveredAt: expect.any(Number),
        });
    });

    it("reserves the slot again before retrying a role that was refused outright", async () => {
        const s = scenario(24);
        await expect(retryNationalityRole(clientOf(s), pending("failed"))).resolves.toBe("done");
        expect(savedFields(s.tx.$executeRaw)).toMatchObject({
            nationalityRoleDeliveryState: "issuing",
            nationalityRoleIssuedAt: expect.any(Number),
        });
        expect(s.member.roles.add).toHaveBeenCalledTimes(1);
    });

    it("does not exceed the limit: a refused role stays pending while the country is full", async () => {
        const s = scenario(25);
        const before = Date.now();
        await expect(retryNationalityRole(clientOf(s), pending("failed"))).resolves.toBe("failed");
        expect(s.member.roles.add).not.toHaveBeenCalled();
        const fields = savedFields(s.rawDb.$executeRaw);
        expect(fields).toMatchObject({ nationalityRolePending: true, nationalityRoleDeliveryState: "failed", nationalityRoleAttempts: 2 });
        expect(fields.nationalityRoleRetryAt).toBeGreaterThanOrEqual(before + roleRetryDelayMs(2));
    });

    it("leaves alone a delivery that sheet creation may still be finishing", async () => {
        const s = scenario(24);
        await expect(retryNationalityRole(clientOf(s), pending("issuing", { nationalityRoleIssuedAt: Date.now() }))).resolves.toBeNull();
        expect(s.rawGuild.members.fetch).not.toHaveBeenCalled();
        expect(s.rawDb.$executeRaw).not.toHaveBeenCalled();
    });

    it("picks up a delivery left in issuing by a crash", async () => {
        const s = scenario(24);
        await expect(
            retryNationalityRole(clientOf(s), pending("issuing", { nationalityRoleIssuedAt: Date.now() - 10 * 60_000 })),
        ).resolves.toBe("done");
    });

    it("releases the reserved slot and stops when the person left the server", async () => {
        const s = scenario(24);
        s.rawGuild.members.fetch.mockRejectedValueOnce(Object.assign(new Error("Unknown Member"), { code: 10007, status: 404 }));
        await expect(retryNationalityRole(clientOf(s), pending("uncertain"))).resolves.toBe("failed");
        expect(savedFields(s.rawDb.$executeRaw)).toMatchObject({
            nationalityRoleDeliveryState: "failed",
            nationalityRoleAttempts: ROLE_RETRY_MAX_ATTEMPTS,
        });
        expect(s.rawDb.dreemycards_audit.create).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ action: "nationality.role.blocked", targetId: "player" }) }),
        );
    });

    it("waits longer after each failure and hands over to staff at the last attempt", async () => {
        expect([1, 2, 3, 7, 12].map(roleRetryDelayMs)).toEqual([60_000, 120_000, 240_000, 3_600_000, 3_600_000]);
        const s = scenario(24);
        s.member.roles.add.mockRejectedValue(Object.assign(new Error("Missing Permissions"), { status: 403 }));
        await retryNationalityRole(clientOf(s), pending("uncertain", { nationalityRoleAttempts: 3 }));
        expect(savedFields(s.rawDb.$executeRaw)).toMatchObject({ nationalityRoleDeliveryState: "failed", nationalityRoleAttempts: 4 });
        expect(s.rawDb.dreemycards_audit.create).not.toHaveBeenCalled();

        await retryNationalityRole(clientOf(s), pending("uncertain", { nationalityRoleAttempts: ROLE_RETRY_MAX_ATTEMPTS - 1 }));
        expect(s.rawDb.dreemycards_audit.create).toHaveBeenCalledTimes(1);
    });

    it("keeps counting a role that was granted even if removing the old one failed", async () => {
        const s = scenario(24);
        s.member.roles.remove.mockRejectedValueOnce(Object.assign(new Error("Missing Permissions"), { status: 403 }));
        await expect(retryNationalityRole(clientOf(s), pending("uncertain"))).resolves.toBe("failed");
        expect(savedFields(s.rawDb.$executeRaw)).toMatchObject({ nationalityRoleDeliveredAt: expect.any(Number) });
    });

    it("drops a legacy record without a delivery id from the queue", async () => {
        const s = scenario(24);
        const row = pending("uncertain");
        delete (row.stats as Record<string, unknown>).nationalityRoleDeliveryId;
        await expect(retryNationalityRole(clientOf(s), row)).resolves.toBeNull();
        expect(s.member.roles.add).not.toHaveBeenCalled();
        expect(savedFields(s.rawDb.$executeRaw)).toEqual({ nationalityRoleAttempts: ROLE_RETRY_MAX_ATTEMPTS });
    });

    it("one failing record does not stop the next one in the same cycle", async () => {
        const s = scenario(24);
        s.rawDb.$queryRaw.mockResolvedValueOnce([
            pending("uncertain"),
            { ...pending("uncertain"), uuid: "sheet-2", discordId: "player-2" },
        ]);
        s.rawDb.$executeRaw.mockRejectedValueOnce(new Error("banco fora do ar"));
        startNationalityRoleRetry(clientOf(s));
        for (let n = 0; n < 20; n++) await new Promise((resolve) => setImmediate(resolve));
        expect(s.rawGuild.members.fetch).toHaveBeenCalledTimes(2);
        expect(s.rawDb.$executeRaw).toHaveBeenCalledTimes(2);
    });
});

it("commits the promise draw before allocation and consumes it only on successful creation", async () => {
    const s = scenario(0);
    s.tx.dreemyrp_promise_rolls.upsert.mockResolvedValue({ roll: 11, used: false });
    await expect(createNationalSheet(s.db, null, null, input)).rejects.toMatchObject({ roll: 11 });
    expect(s.tx.dreemyrp_sheets.create).not.toHaveBeenCalled();
    expect(s.tx.dreemyrp_promise_rolls.update).not.toHaveBeenCalled();
    await expect(createNationalSheet(s.db, null, null, { ...input, promiseFaces: ["passe", "drible", "chute"] })).rejects.toThrow("slot");
    expect(s.tx.dreemyrp_promise_rolls.update).not.toHaveBeenCalled();
    await expect(createNationalSheet(s.db, null, null, { ...input, promiseFaces: ["passe", "passe", "passe"] })).resolves.toMatchObject({
        rolled: 11,
    });
    expect(s.tx.dreemyrp_sheets.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
            dice: expect.objectContaining({ passe: 15 }),
            promiseFaces: ["passe", "passe", "passe"],
            promiseDiscounts: 3,
        }),
    });
    expect(s.tx.dreemyrp_promise_rolls.update).toHaveBeenCalledWith({ where: { discordId: input.discordId }, data: { used: true } });
    s.tx.dreemyrp_sheets.findUnique.mockResolvedValue({ uuid: "sheet", skillId: input.skillId });
    await expect(createNationalSheet(s.db, null, null, input)).rejects.toThrow("já tem ficha");
    expect(s.tx.dreemyrp_sheets.create).toHaveBeenCalledTimes(1);
});
