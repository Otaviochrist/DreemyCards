import { Collection, type Guild } from "discord.js";
import type { PrismaClient } from "@prisma/client";
import { NATIONALITIES, nationalityByCode, sheetNationality } from "../src/config/nationalities";
import { RP_SKILLS } from "../src/config/rp";
import { countryRoleCount, createNationalSheet, nationalityPayload } from "../src/rp/nationality";

const brazil = nationalityByCode("BR")!;
const argentina = nationalityByCode("AR")!;
const input = { discordId: "player", name: "Jogador", position: "gk" as const, skillId: Object.keys(RP_SKILLS)[0] };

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
        $queryRaw: jest.fn().mockResolvedValue([{ locked: true }]),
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
    };
    return { db: db as unknown as PrismaClient, guild: guild as unknown as Guild, rawGuild: guild, rawDb: db, tx, member };
}

afterEach(() => jest.restoreAllMocks());

it("offers exactly the 40 approved nationalities in two Discord menus of 20", () => {
    expect(NATIONALITIES).toHaveLength(40);
    expect(new Set(NATIONALITIES.map((country) => country.roleId)).size).toBe(40);
    expect(NATIONALITIES.map((country) => country.name)).not.toContain("Internacional");
    const menus = nationalityPayload(["first", "second"]).components;
    expect(menus.map((row) => row.components[0].options.length)).toEqual([20, 20]);
    expect(sheetNationality({ nationality: "BR" })).toBe(brazil);
    expect(sheetNationality({ nationality: "invalid" })).toBeUndefined();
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
    expect(s.rawDb.$executeRaw.mock.calls[0]).toContain("failed");
});

it("does not create a sheet if a full member count cannot be fetched", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const s = scenario(0);
    s.rawGuild.members.list.mockRejectedValueOnce(new Error("Missing privileged intent"));
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("conferir as vagas");
    expect(s.tx.dreemyrp_sheets.create).not.toHaveBeenCalled();
});

it("rejects competing confirmations when another process holds the guild capacity lock", async () => {
    const s = scenario(24);
    s.tx.$queryRaw.mockResolvedValueOnce([{ locked: false }]);
    await expect(createNationalSheet(s.db, s.guild, brazil, input)).rejects.toThrow("Outra ficha");
    expect(s.rawGuild.members.list).not.toHaveBeenCalled();
    expect(s.tx.dreemyrp_sheets.create).not.toHaveBeenCalled();
});

it("prevents replacing an existing nationality even after a sheet reset", async () => {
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
    expect(s.rawDb.$executeRaw.mock.calls[0]).toContain("uncertain");
});
