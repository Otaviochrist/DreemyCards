import type { PrismaClient } from "@prisma/client";
import type DreemyClient from "../client";
import { sheetNationality } from "../config/nationalities";
import { isFiniteNumber, isRecord } from "../functions/jsonGuards";
import { NationalityError } from "./nationalityError";
import { guildOccupancy, vacancyError } from "./nationalityOccupancy";
import { inTurn } from "./nationalityQueue";
import { CREATION_LOCK_TIMEOUT_MS, ensureCapacity, lockTurn } from "./nationalityCapacity";
import {
    deliverRole,
    ROLE_ISSUING_GRACE_MS,
    ROLE_RETRY_BASE_MS,
    ROLE_RETRY_MAX_ATTEMPTS,
    roleRetryDelayMs,
    saveDelivery,
    type DeliveryState,
} from "./nationalityDelivery";

type PendingRow = { uuid: string; discordId: string; stats: unknown };

async function giveUp(client: DreemyClient, row: PendingRow, reason: string): Promise<void> {
    console.error(`[nationality] Cargo de seleção de ${row.discordId} ficou pendente para a staff: ${reason}`);
    try {
        await client.prisma.dreemycards_audit.create({
            data: {
                actorId: "system",
                action: "nationality.role.blocked",
                targetId: row.discordId,
                details: { sheetId: row.uuid, reason },
            },
        });
    } catch (error) {
        console.error("[nationality] Não foi possível registrar a pendência do cargo na auditoria:", error);
    }
}

/**
 * Tenta de novo a entrega de um cargo de seleção que ficou pendente (A-10).
 * - `uncertain`/`issuing`: a vaga já está reservada; basta entregar.
 * - `failed`: não há reserva; a vaga é conferida e reservada de novo antes de entregar.
 * Devolve o estado final, ou `null` quando nada foi feito neste ciclo.
 */
export async function retryNationalityRole(client: DreemyClient, row: PendingRow): Promise<DeliveryState | "issuing" | null> {
    const db = client.prisma;
    const stats = isRecord(row.stats) ? row.stats : {};
    const country = sheetNationality(stats);
    const guildId = stats.nationalityGuildId;
    const deliveryId = stats.nationalityRoleDeliveryId;
    const state = stats.nationalityRoleDeliveryState;
    const attempts = (isFiniteNumber(stats.nationalityRoleAttempts) ? stats.nationalityRoleAttempts : 0) + 1;
    if (!country || typeof guildId !== "string" || typeof deliveryId !== "string") {
        // Registro legado sem identificador de entrega: não há como gravar com segurança. Sai da fila.
        await db.$executeRaw`UPDATE dreemyrp_sheets
            SET stats = stats::jsonb || ${JSON.stringify({ nationalityRoleAttempts: ROLE_RETRY_MAX_ATTEMPTS })}::jsonb
            WHERE uuid = ${row.uuid}`;
        await giveUp(client, row, "registro de entrega incompleto");
        return null;
    }
    const issuedAt = isFiniteNumber(stats.nationalityRoleIssuedAt) ? stats.nationalityRoleIssuedAt : 0;
    if (state === "issuing" && Date.now() - issuedAt < ROLE_ISSUING_GRACE_MS) return null;

    /** Mantém o estado, conta a tentativa e agenda a próxima; avisa a staff quando o bot desiste. */
    const postpone = async (keep: "issuing" | DeliveryState, reason: string) => {
        await saveDelivery(db, row.uuid, deliveryId, {
            nationalityRolePending: true,
            nationalityRoleDeliveryState: keep,
            nationalityRoleAttempts: attempts,
            nationalityRoleRetryAt: Date.now() + roleRetryDelayMs(attempts),
        });
        if (attempts >= ROLE_RETRY_MAX_ATTEMPTS) await giveUp(client, row, reason);
        return keep;
    };

    const guild = client.guilds.cache.get(guildId);
    if (!guild) return postpone(state === "failed" ? "failed" : "uncertain", "servidor indisponível para o bot");

    if (state === "failed") {
        // Falha definitiva não reserva vaga: confere e reserva de novo, como na criação.
        try {
            const occupancy = await guildOccupancy(guild);
            const turn = `${guild.id}:${country.code}`;
            const reserved = await inTurn(turn, () =>
                db.$transaction(
                    async (tx) => {
                        await lockTurn(tx, turn);
                        await ensureCapacity(tx, guild.id, country, occupancy, row.discordId);
                        return saveDelivery(tx, row.uuid, deliveryId, {
                            nationalityRolePending: true,
                            nationalityRoleDeliveryState: "issuing",
                            nationalityRoleIssuedAt: Date.now(),
                        });
                    },
                    { timeout: 20_000, maxWait: CREATION_LOCK_TIMEOUT_MS },
                ),
            );
            if (!reserved) return null; // a ficha mudou de entrega (reset ou nova criação)
        } catch (error) {
            const reason = error instanceof NationalityError ? error.message : vacancyError(error);
            if (!(error instanceof NationalityError)) console.error("[nationality] Falha ao reservar a vaga na nova tentativa:", error);
            return postpone("failed", reason);
        }
    }

    const delivery = await deliverRole(guild, country, row.discordId);
    if (delivery.state === "done") {
        await saveDelivery(db, row.uuid, deliveryId, {
            nationalityRolePending: false,
            nationalityRoleDeliveryState: "done",
            nationalityRoleDeliveredAt: Date.now(),
            nationalityRoleAttempts: attempts,
        });
        return "done";
    }
    if (delivery.gone) {
        // Saiu do servidor: libera a reserva e para de tentar.
        await saveDelivery(db, row.uuid, deliveryId, {
            nationalityRolePending: true,
            nationalityRoleDeliveryState: "failed",
            nationalityRoleAttempts: ROLE_RETRY_MAX_ATTEMPTS,
        });
        await giveUp(client, row, "a pessoa não está mais no servidor");
        return "failed";
    }
    if (delivery.granted) {
        // Cargo entregue; faltou tirar o de outra seleção. Conta como entregue para o limite.
        await saveDelivery(db, row.uuid, deliveryId, {
            nationalityRolePending: true,
            nationalityRoleDeliveryState: "failed",
            nationalityRoleDeliveredAt: Date.now(),
        });
    }
    const reason = delivery.error instanceof Error ? delivery.error.message : "falha ao entregar o cargo";
    return postpone(delivery.state, reason);
}

/** Pendências vencidas, mais antigas primeiro. O filtro é por campos do JSON; a tabela de fichas é pequena. */
export function pendingNationalityRoles(db: PrismaClient, limit = 10, now = Date.now()): Promise<PendingRow[]> {
    return db.$queryRaw<PendingRow[]>`SELECT uuid, "discordId", stats FROM dreemyrp_sheets
        WHERE stats->>'nationalityRolePending' = 'true'
            AND COALESCE((stats->>'nationalityRoleRetryAt')::bigint, 0) <= ${now}::bigint
            AND COALESCE((stats->>'nationalityRoleAttempts')::int, 0) < ${ROLE_RETRY_MAX_ATTEMPTS}::int
        ORDER BY COALESCE((stats->>'nationalityRoleRetryAt')::bigint, 0)
        LIMIT ${limit}::int`;
}

const retryStarted = new WeakSet<DreemyClient>();

/** Agendador: no ready e a cada minuto, uma pendência por vez. Uma falha não interrompe as seguintes. */
export function startNationalityRoleRetry(client: DreemyClient): void {
    if (retryStarted.has(client)) return;
    retryStarted.add(client);
    let running = false;
    const tick = async () => {
        if (running) return;
        running = true;
        try {
            for (const row of await pendingNationalityRoles(client.prisma)) {
                try {
                    await retryNationalityRole(client, row);
                } catch (error) {
                    console.error("[nationality] Falha na nova tentativa do cargo:", row.discordId, error);
                }
            }
        } catch (error) {
            console.error("[nationality] Falha ao consultar os cargos pendentes:", error);
        } finally {
            running = false;
        }
    };
    void tick();
    setInterval(() => void tick(), ROLE_RETRY_BASE_MS).unref();
}
