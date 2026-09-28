import DreemyClient from "../client";
import { Prisma } from "@prisma/client";

export type EconomyResult =
    | { ok: true }
    | { ok: false; reason: "not_found" | "insufficient_funds" | "already_owned" | "not_owned" };

export async function buyPlayer(
    client: DreemyClient,
    userId: string,
    playerId: string,
    price: number,
): Promise<EconomyResult> {
    return client.prisma.$transaction(async (tx) => {
        const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
        if (!user) return { ok: false, reason: "not_found" } as const;
        if (user.elenco.includes(playerId)) return { ok: false, reason: "already_owned" } as const;

        const charged = await tx.dreemycards_users.updateMany({
            where: { id: userId, money: { gte: price } },
            data: { money: { decrement: price }, elenco: { push: playerId } },
        });
        return charged.count === 1
            ? { ok: true } as const
            : { ok: false, reason: "insufficient_funds" } as const;
    });
}

export async function sellPlayer(
    client: DreemyClient,
    userId: string,
    playerId: string,
    price: number,
): Promise<EconomyResult> {
    try {
        return await client.prisma.$transaction(async (tx) => {
        const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
        if (!user) return { ok: false, reason: "not_found" } as const;
        const index = user.elenco.indexOf(playerId);
        if (index === -1) return { ok: false, reason: "not_owned" } as const;

        const elenco = [...user.elenco];
        elenco.splice(index, 1);
        await tx.dreemycards_users.update({
            where: { id: userId },
            data: { money: { increment: price }, elenco },
        });
        return { ok: true } as const;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
            return { ok: false, reason: "not_owned" } as const;
        }
        throw error;
    }
}

export async function chargePack(
    client: DreemyClient,
    userId: string,
    price: number,
): Promise<boolean> {
    const result = await client.prisma.dreemycards_users.updateMany({
        where: { id: userId, money: { gte: price } },
        data: { money: { decrement: price } },
    });
    return result.count === 1;
}

export async function chargePackAndAwardPlayers(
    client: DreemyClient,
    userId: string,
    price: number,
    players: Array<{ id: string; resaleValue: number }>,
): Promise<boolean> {
    try {
        return await client.prisma.$transaction(async (tx) => {
            const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
            if (!user || user.money < price) return false;

            const elenco = [...user.elenco];
            let resaleTotal = 0;
            for (const player of players) {
                if (elenco.includes(player.id)) {
                    resaleTotal += player.resaleValue;
                } else {
                    elenco.push(player.id);
                }
            }

            await tx.dreemycards_users.update({
                where: { id: userId },
                data: {
                    money: user.money - price + resaleTotal,
                    elenco,
                },
            });
            return true;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
            return false;
        }
        throw error;
    }
}

export async function claimCooldown(
    client: DreemyClient,
    userId: string,
    field: "obterCooldown" | "dailyCommonCooldown" | "dailyAssinanteCooldown" | "dailyBoosterCooldown",
    durationMs: number,
): Promise<boolean> {
    const update = await client.prisma.dreemycards_users.updateMany({
        where: { id: userId, [field]: { lte: BigInt(Date.now()) } },
        data: { [field]: BigInt(Date.now() + durationMs) },
    });
    return update.count === 1;
}

export async function addPackPlayer(
    client: DreemyClient,
    userId: string,
    playerId: string,
    resaleValue: number,
): Promise<"added" | "duplicate"> {
    return client.prisma.$transaction(async (tx) => {
        const user = await tx.dreemycards_users.findUnique({ where: { id: userId } });
        if (!user) throw new Error("User not found while awarding pack player");
        if (user.elenco.includes(playerId)) {
            await tx.dreemycards_users.update({
                where: { id: userId },
                data: { money: { increment: resaleValue } },
            });
            return "duplicate";
        }
        await tx.dreemycards_users.update({
            where: { id: userId },
            data: { elenco: { push: playerId } },
        });
        return "added";
    });
}
