import type { Prisma } from "@prisma/client";
import { NATIONALITY_LIMIT, nationalityLabel, type Nationality } from "../config/nationalities";
import { isFiniteNumber, isRecord } from "../functions/jsonGuards";
import { NationalityError } from "./nationalityError";
import { OCCUPANCY_LAG_MS, type Occupancy } from "./nationalityOccupancy";

export const CREATION_LOCK_TIMEOUT_MS = 8_000;

export function isLockTimeout(error: unknown): boolean {
    const text = error instanceof Error ? error.message : "";
    const code = isRecord(error) && isRecord(error.meta) ? error.meta.code : undefined;
    // 55P03: lock_timeout do PostgreSQL. P2028: a transação não conseguiu conexão ou estourou o próprio limite.
    return code === "55P03" || text.includes("55P03") || text.includes("lock timeout") || (isRecord(error) && error.code === "P2028");
}

export type Tx = Prisma.TransactionClient;

/** Serializa a conferência de vagas e a reserva da entrega entre processos; a fila do processo já ordenou as locais. */
export async function lockTurn(tx: Tx, turn: string): Promise<void> {
    await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${CREATION_LOCK_TIMEOUT_MS}ms`}, true)`;
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('dreemy:nationality'), hashtext(${turn}))`;
}

/** Lança NationalityError se a seleção não tem vaga para esta pessoa. Chamar com o lock da seleção. */
export async function ensureCapacity(tx: Tx, guildId: string, country: Nationality, occupancy: Occupancy, discordId: string): Promise<void> {
    const holders = occupancy.holders.get(country.roleId) ?? new Set<string>();
    if (holders.has(discordId)) return;
    const full = new NationalityError(
        `${nationalityLabel(country)} está lotada (${NATIONALITY_LIMIT}/${NATIONALITY_LIMIT}). Escolha outra seleção.`,
        true,
    );
    if (holders.size >= NATIONALITY_LIMIT) throw full;
    // O retrato do Discord pode ter até OCCUPANCY_TTL_MS. O banco completa a conta, sob o lock:
    // entregas em andamento e cargos entregues depois que o retrato foi tirado.
    const since = occupancy.startedAt - OCCUPANCY_LAG_MS;
    const deliveries = await tx.dreemyrp_sheets.findMany({
        where: {
            AND: [
                { stats: { path: ["nationalityGuildId"], equals: guildId } },
                { stats: { path: ["nationality"], equals: country.code } },
                {
                    OR: [
                        { stats: { path: ["nationalityRoleDeliveryState"], equals: "issuing" } },
                        { stats: { path: ["nationalityRoleDeliveryState"], equals: "uncertain" } },
                        { stats: { path: ["nationalityRoleDeliveredAt"], gte: since } },
                    ],
                },
            ],
        },
        select: { discordId: true, stats: true },
    });
    const uncounted = deliveries.filter((delivery) => delivery.discordId !== discordId && !holders.has(delivery.discordId));
    const delivered = uncounted.filter((delivery) => {
        const stats = isRecord(delivery.stats) ? delivery.stats : {};
        const state = stats.nationalityRoleDeliveryState;
        return state !== "issuing" && state !== "uncertain" && isFiniteNumber(stats.nationalityRoleDeliveredAt);
    }).length;
    if (holders.size + delivered >= NATIONALITY_LIMIT) throw full;
    if (holders.size + uncounted.length >= NATIONALITY_LIMIT)
        throw new NationalityError(
            "As últimas vagas desta seleção têm entregas de cargo em andamento. Tente novamente ou procure a staff.",
        );
}
