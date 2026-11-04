import type DreemyClient from "../src/client";
import {
    CLUB_ROLES,
    PLAYER_ROLE_GUILD,
    POSITION_ROLES,
    SKILL_ROLES,
    STAR_ROLES,
    WITHOUT_CLUB,
    WITHOUT_SHEET,
    WITH_SHEET,
} from "../src/config/playerRoles";
import { RP_POSITIONS, RP_SKILLS, starsFromCreationRoll } from "../src/config/rp";
import { SERIE_A_CLUBS } from "../src/config/serieA";
import { desiredPlayerRoles, queuePlayerRoles, syncPlayerRoles } from "../src/rp/playerRoles";

const ready = { position: "gk", skillId: "muralha", fintas: 5 };

it("maps every supported position, skill and club to a distinct role", () => {
    expect(Object.keys(POSITION_ROLES).sort()).toEqual([...RP_POSITIONS].sort());
    expect(Object.keys(SKILL_ROLES).sort()).toEqual(Object.keys(RP_SKILLS).sort());
    expect(Object.keys(CLUB_ROLES).sort()).toEqual([...SERIE_A_CLUBS].sort());
    expect(new Set([...Object.values(POSITION_ROLES), ...Object.values(SKILL_ROLES), ...Object.values(CLUB_ROLES)]).size).toBe(39);
});

it("rolls 5 stars only on 12", () => {
    expect(Array.from({ length: 12 }, (_, index) => starsFromCreationRoll(index + 1))).toEqual([2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5]);
});

it("projects creation, reset, club changes and departure from the saved state", () => {
    const sheetRoles = [WITH_SHEET, POSITION_ROLES.gk, SKILL_ROLES.muralha, STAR_ROLES[5]];
    expect(desiredPlayerRoles(null, null)).toEqual(new Set([WITHOUT_SHEET]));
    expect(desiredPlayerRoles({ position: "mc", skillId: null, fintas: 5 }, null)).toEqual(new Set([WITHOUT_SHEET]));
    expect(desiredPlayerRoles(ready, null)).toEqual(new Set([...sheetRoles, WITHOUT_CLUB]));
    expect(desiredPlayerRoles(ready, "Flamengo")).toEqual(new Set([...sheetRoles, CLUB_ROLES.Flamengo]));
    expect(desiredPlayerRoles(ready, "Fluminense")).toEqual(new Set([...sheetRoles, CLUB_ROLES.Fluminense]));
});

function scenario() {
    const roles = new Set([CLUB_ROLES.Flamengo, "staff", "nationality"]);
    const tx = {
        $queryRaw: jest.fn().mockResolvedValue([{ locked: true }]),
        dreemyrp_role_sync: {
            upsert: jest.fn(),
            findUnique: jest.fn().mockResolvedValue({ version: "first" }),
            updateMany: jest.fn(),
            deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        dreemyrp_sheets: { findUnique: jest.fn().mockResolvedValue(ready) },
        dreemyrp_members: { findFirst: jest.fn().mockResolvedValue({ clubId: "club" }) },
        dreemyrp_clubs: { findUnique: jest.fn().mockResolvedValue({ name: "Fluminense" }) },
    };
    const rest = {
        get: jest.fn(async () => ({ roles: [...roles] })),
        put: jest.fn(async (route: string) => roles.add(route.split("/").at(-1)!)),
        delete: jest.fn(async (route: string) => roles.delete(route.split("/").at(-1)!)),
    };
    const client = {
        rest,
        prisma: { $transaction: jest.fn(async (run: (value: typeof tx) => Promise<unknown>) => run(tx)) },
    } as unknown as DreemyClient;
    return { client, rest, tx, roles };
}

it("queues a new version only for the configured server", async () => {
    const { tx } = scenario();
    const database = tx as unknown as Parameters<typeof queuePlayerRoles>[0];
    await queuePlayerRoles(database, "other", "player");
    expect(tx.dreemyrp_role_sync.upsert).not.toHaveBeenCalled();
    await queuePlayerRoles(database, PLAYER_ROLE_GUILD, "player");
    const call = tx.dreemyrp_role_sync.upsert.mock.calls[0][0];
    expect(call.create.version).toBe(call.update.version);
});

it("resumes a partial delivery from current roles and preserves unrelated roles", async () => {
    const { client, rest, tx, roles } = scenario();
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        rest.delete.mockRejectedValueOnce(new Error("Discord unavailable"));
        expect(await syncPlayerRoles(client, PLAYER_ROLE_GUILD, "player")).toBe(false);
        expect(roles.has(WITH_SHEET)).toBe(true);
        expect(tx.dreemyrp_role_sync.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { discordId: "player", version: "first" } }),
        );
        expect(await syncPlayerRoles(client, PLAYER_ROLE_GUILD, "player")).toBe(true);
        expect(roles).toEqual(new Set([...desiredPlayerRoles(ready, "Fluminense"), "staff", "nationality"]));
    } finally {
        log.mockRestore();
    }
});

it("leaves a superseding version queued and reconciles to the latest club", async () => {
    const { client, tx, roles } = scenario();
    tx.dreemyrp_role_sync.deleteMany.mockResolvedValueOnce({ count: 0 });
    expect(await syncPlayerRoles(client, PLAYER_ROLE_GUILD, "player")).toBe(false);
    expect(tx.dreemyrp_role_sync.deleteMany).toHaveBeenLastCalledWith({ where: { discordId: "player", version: "first" } });
    tx.dreemyrp_role_sync.findUnique.mockResolvedValue({ version: "second" });
    tx.dreemyrp_members.findFirst.mockResolvedValue(null);
    expect(await syncPlayerRoles(client, PLAYER_ROLE_GUILD, "player")).toBe(true);
    expect(roles).toEqual(new Set([...desiredPlayerRoles(ready, null), "staff", "nationality"]));
});

it("does not send a second delivery while another worker owns the lock", async () => {
    const { client, rest, tx } = scenario();
    tx.$queryRaw.mockResolvedValueOnce([{ locked: false }]);
    expect(await syncPlayerRoles(client, PLAYER_ROLE_GUILD, "player")).toBe(false);
    expect(rest.get).not.toHaveBeenCalled();
    expect(tx.dreemyrp_role_sync.deleteMany).not.toHaveBeenCalled();
});
