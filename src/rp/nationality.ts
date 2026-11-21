import { getOrCreatePromiseRoll, allocatePromise, isPromiseRoll, PROMISE_DISCOUNTS, PromiseAllocationRequired } from "./promise";
import { queuePlayerRoles } from "./playerRoles";
import { randomUUID } from "node:crypto";
import type { Guild } from "discord.js";
import type { PrismaClient, Prisma } from "@prisma/client";
import { sheetNationality, type Nationality } from "../config/nationalities";
import { SELECTABLE_SKILL_IDS, starsFromCreationRoll, type RpPosition } from "../config/rp";
import { initialSheetProgress } from "./store";
import { rollDie } from "./dice";
import { withPlayerName, type PlayerGender } from "./sheetIdentity";
import { NationalityError } from "./nationalityError";
import { clearOccupancyCache, guildOccupancy, vacancyError, type Occupancy } from "./nationalityOccupancy";
import { BUSY_MESSAGE, clearCreationQueues, inTurn } from "./nationalityQueue";
import { CREATION_LOCK_TIMEOUT_MS, ensureCapacity, isLockTimeout, lockTurn } from "./nationalityCapacity";
import { deliverRole, roleRetryDelayMs, saveDelivery } from "./nationalityDelivery";

/** Fachada: os módulos `nationality*.ts` guardam as peças; quem importa daqui não precisa saber da divisão. */
export { NationalityError } from "./nationalityError";
export { nationalityMenuIds, nationalityPayload } from "./nationalityUi";
export { availableNationalityPayload, countryRoleCount, OCCUPANCY_TTL_MS } from "./nationalityOccupancy";
export { CREATION_QUEUE_MAX, CREATION_QUEUE_WAIT_MS } from "./nationalityQueue";
export { ROLE_RETRY_BASE_MS, ROLE_RETRY_MAX_ATTEMPTS, roleRetryDelayMs } from "./nationalityDelivery";
export { pendingNationalityRoles, retryNationalityRole, startNationalityRoleRetry } from "./nationalityRetry";

export function resetNationalityOccupancy(): void {
    clearOccupancyCache();
    clearCreationQueues();
}

type Creation = {
    discordId: string;
    name: string;
    gender: PlayerGender;
    position: RpPosition;
    skillId: string;
    promiseFaces?: readonly string[];
};

export async function createNationalSheet(db: PrismaClient, guild: Guild | null, country: Nationality | null, input: Creation) {
    if (!SELECTABLE_SKILL_IDS.some((id) => id === input.skillId)) throw new NationalityError("Escolha uma habilidade válida.");
    const deliveryId = country ? randomUUID() : null;
    if (country && !guild) throw new NationalityError("Escolha sua seleção no servidor do Dreemy.");
    // O Discord é consultado antes da transação: nenhuma conexão do banco fica presa esperando a API.
    let occupancy: Occupancy | null = null;
    if (country && guild) {
        try {
            occupancy = await guildOccupancy(guild);
        } catch (error) {
            if (error instanceof NationalityError) throw error;
            console.error("[nationality] Falha ao consultar os membros:", error);
            throw new NationalityError(vacancyError(error));
        }
        if (!occupancy.roleIds.size) throw new NationalityError("Essas seleções pertencem a outro servidor.");
    }
    // O limite é por seleção, então a vez também é: seleções diferentes não esperam umas pelas outras.
    const turn = country && guild ? `${guild.id}:${country.code}` : null;
    const save = () =>
        db
            .$transaction(
                async (tx) => {
                    // No Discord role mutation happens before this transaction commits.
                    if (turn) await lockTurn(tx, turn);
                    const existing = await tx.dreemyrp_sheets.findUnique({ where: { discordId: input.discordId } });
                    if (existing?.skillId) throw new NationalityError("Você já tem ficha neste Discord.");
                    if (await tx.dreemyrp_influencers.findUnique({ where: { discordId: input.discordId } }))
                        throw new NationalityError("Você já tem cadastro de Influencer neste Discord.");
                    const previous = sheetNationality(existing?.stats);
                    if (previous && previous.code !== country?.code)
                        throw new NationalityError("A nacionalidade da sua ficha não pode ser alterada.");
                    const account = !existing ? await getOrCreatePromiseRoll(tx, input.discordId) : null;
                    const promise = account && !account.used && isPromiseRoll(account.roll);
                    const progress = initialSheetProgress(input.position);
                    if (promise) {
                        if (!input.promiseFaces) return { promiseRoll: account.roll! } as const;
                        const error = allocatePromise(progress, input.promiseFaces);
                        if (error) throw new NationalityError(error);
                    }
                    if (country && guild && occupancy) await ensureCapacity(tx, guild.id, country, occupancy, input.discordId);
                    const stats = { ...withPlayerName(existing?.stats, input.name), playerGender: input.gender };
                    if (country)
                        Object.assign(stats, {
                            nationality: country.code,
                            nationalityGuildId: guild!.id,
                            nationalityRolePending: true,
                            nationalityRoleDeliveryId: deliveryId,
                            nationalityRoleDeliveryState: "issuing",
                            nationalityRoleIssuedAt: Date.now(),
                            nationalityRoleAttempts: 0,
                        });
                    const data = {
                        position: input.position,
                        skillId: input.skillId,
                        dice: progress.dice as unknown as Prisma.InputJsonValue,
                        trained: progress.trained,
                        ...(promise ? { promiseFaces: [...input.promiseFaces!], promiseDiscounts: PROMISE_DISCOUNTS } : {}),
                        stats: stats as unknown as Prisma.InputJsonValue,
                    };
                    const fintasRoll = existing ? null : rollDie(12);
                    const sheet = existing
                        ? await tx.dreemyrp_sheets.update({ where: { uuid: existing.uuid }, data })
                        : await tx.dreemyrp_sheets.create({
                              data: { ...data, discordId: input.discordId, fintas: starsFromCreationRoll(fintasRoll!) },
                          });
                    if (account && !account.used)
                        await tx.dreemyrp_promise_rolls.update({ where: { discordId: input.discordId }, data: { used: true } });
                    await queuePlayerRoles(tx, guild?.id, input.discordId);
                    return { sheet, fintasRoll, rolled: account && !account.used ? account.roll : null } as const;
                },
                { timeout: 20_000, maxWait: CREATION_LOCK_TIMEOUT_MS },
            )
            .catch((error: unknown) => {
                if (!isLockTimeout(error)) throw error;
                throw new NationalityError(BUSY_MESSAGE);
            });
    const result = turn ? await inTurn(turn, save) : await save();
    if ("promiseRoll" in result && result.promiseRoll !== undefined) throw new PromiseAllocationRequired(result.promiseRoll);
    const { sheet, fintasRoll, rolled } = result;
    if (!country || !guild) return { sheet, rolePending: false, rolled, fintasRoll };
    // The sheet is already committed. Discord errors can never roll back its identity.
    const delivery = await deliverRole(guild, country, input.discordId);
    if (delivery.state !== "done") console.error("[nationality] Ficha salva; sincronização do cargo pendente:", delivery.error);
    let rolePending = delivery.state !== "done";
    try {
        const saved = await saveDelivery(db, sheet.uuid, deliveryId!, {
            nationalityRolePending: rolePending,
            nationalityRoleDeliveryState: delivery.state,
            ...(delivery.granted ? { nationalityRoleDeliveredAt: Date.now() } : {}),
            // A nova tentativa automática começa em um minuto (startNationalityRoleRetry).
            ...(rolePending ? { nationalityRoleAttempts: 1, nationalityRoleRetryAt: Date.now() + roleRetryDelayMs(1) } : {}),
        });
        if (!saved) rolePending = true;
    } catch (error) {
        rolePending = true;
        console.error("[nationality] Falha ao atualizar o estado da entrega; ficha preservada:", error);
    }
    return { sheet, rolePending, rolled, fintasRoll };
}
