import type DreemyClient from "../src/client";
import { importLegacyBlacklist, isUserBlacklisted, setUserBlacklisted } from "../src/security/authorization";

type Blocked = { discordId: string; actorId: string };
type CardUser = { id: string; blacklist: boolean };

function harness(cardUsers: CardUser[] = []) {
    const blocked: Blocked[] = [];
    const db = {
        dreemysecurity_blacklist: {
            findUnique: async ({ where }: { where: { discordId: string } }) =>
                blocked.find((row) => row.discordId === where.discordId) ?? null,
            upsert: async ({ where, create }: { where: { discordId: string }; create: Blocked }) => {
                if (!blocked.some((row) => row.discordId === where.discordId)) blocked.push({ ...create });
            },
            deleteMany: async ({ where }: { where: { discordId: string } }) => {
                const index = blocked.findIndex((row) => row.discordId === where.discordId);
                if (index >= 0) blocked.splice(index, 1);
            },
            createMany: async ({ data }: { data: Blocked[] }) => {
                const fresh = data.filter((row) => !blocked.some((b) => b.discordId === row.discordId));
                blocked.push(...fresh);
                return { count: fresh.length };
            },
        },
        dreemycards_users: {
            findMany: async () => cardUsers.filter((user) => user.blacklist).map((user) => ({ id: user.id })),
            updateMany: async ({ where, data }: { where: { id: string; blacklist: boolean }; data: { blacklist: boolean } }) => {
                const hit = cardUsers.filter((user) => user.id === where.id && user.blacklist === where.blacklist);
                hit.forEach((user) => (user.blacklist = data.blacklist));
                return { count: hit.length };
            },
        },
        $transaction: async <T>(work: (tx: unknown) => Promise<T>) => work(db),
    };
    return { blocked, cardUsers, db: db as never, client: { prisma: db } as unknown as DreemyClient };
}

describe("blacklist por Discord ID (A-01)", () => {
    it("bloqueia quem só joga RP, sem time de cartas", async () => {
        const h = harness();
        expect(await isUserBlacklisted(h.client, "rp-only")).toBe(false);
        expect(await setUserBlacklisted(h.db, "rp-only", true, "staff")).toBe(true);
        expect(await isUserBlacklisted(h.client, "rp-only")).toBe(true);
        expect(h.blocked).toEqual([{ discordId: "rp-only", actorId: "staff" }]);
    });

    it("mantém o campo legado em dia para quem tem time de cartas", async () => {
        const h = harness([{ id: "cards", blacklist: false }]);
        await setUserBlacklisted(h.db, "cards", true, "staff");
        expect(h.cardUsers[0].blacklist).toBe(true);
        await setUserBlacklisted(h.db, "cards", false, "staff");
        expect(h.cardUsers[0].blacklist).toBe(false);
        expect(await isUserBlacklisted(h.client, "cards")).toBe(false);
    });

    it("informa quando nada mudou", async () => {
        const h = harness();
        expect(await setUserBlacklisted(h.db, "x", false, "staff")).toBe(false);
        await setUserBlacklisted(h.db, "x", true, "staff");
        expect(await setUserBlacklisted(h.db, "x", true, "outra-staff")).toBe(false);
        expect(h.blocked).toEqual([{ discordId: "x", actorId: "staff" }]);
    });

    it("importa bloqueios antigos uma única vez e não refaz um bloqueio removido", async () => {
        const h = harness([
            { id: "antigo", blacklist: true },
            { id: "livre", blacklist: false },
        ]);
        expect(await importLegacyBlacklist(h.db)).toBe(1);
        expect(await importLegacyBlacklist(h.db)).toBe(0);
        expect(await isUserBlacklisted(h.client, "antigo")).toBe(true);
        expect(await isUserBlacklisted(h.client, "livre")).toBe(false);
        await setUserBlacklisted(h.db, "antigo", false, "staff");
        expect(await importLegacyBlacklist(h.db)).toBe(0);
        expect(await isUserBlacklisted(h.client, "antigo")).toBe(false);
    });
});
