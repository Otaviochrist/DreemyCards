import DreemyClient from "../client";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";
import { VAGA_VAZIA } from "./formationController";

/** Erro devolvido pelo Postgres quando uma transação Serializable é abortada por conflito. */
function isSerializationFailure(error: unknown): boolean {
    return error instanceof PrismaClientKnownRequestError && error.code === "P2034";
}

function slotMatchesPlayer(slot: unknown, playerId: string): boolean {
    return typeof slot === "object" && slot !== null && (slot as { id?: string }).id === playerId;
}

/** Tira o jogador vendido da escalacao (copia congelada em `jogadores`). */
export function clearPlayerFromLineup(jogadores: unknown, playerId: string): unknown {
    if (typeof jogadores !== "object" || jogadores === null) return jogadores;
    const next = { ...(jogadores as Record<string, unknown>) };
    if (slotMatchesPlayer(next.gol, playerId)) next.gol = VAGA_VAZIA;
    if (slotMatchesPlayer(next.ca, playerId)) next.ca = VAGA_VAZIA;
    for (const key of ["zag", "mc", "p"] as const) {
        const slots = next[key];
        if (!Array.isArray(slots)) continue;
        next[key] = slots.map((slot) => (slotMatchesPlayer(slot, playerId) ? VAGA_VAZIA : slot));
    }
    return next;
}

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
        const jogadores = clearPlayerFromLineup(user.jogadores, playerId);
        await tx.dreemycards_users.update({
            where: { id: userId },
            data: { money: { increment: price }, elenco, jogadores },
        });
        return { ok: true } as const;
        }, { isolationLevel: "Serializable" });
    } catch (error) {
        if (isSerializationFailure(error)) {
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
        }, { isolationLevel: "Serializable" });
    } catch (error) {
        if (isSerializationFailure(error)) {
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
