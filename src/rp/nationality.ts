import { getOrCreatePromiseRoll, allocatePromise, isPromiseRoll, PROMISE_DISCOUNTS, PromiseAllocationRequired } from "./promise";
import { INFLUENCER_ROLE } from "../config/playerRoles";
import { queuePlayerRoles } from "./playerRoles";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { ActionRowBuilder, AttachmentBuilder, EmbedBuilder, StringSelectMenuBuilder, type Guild } from "discord.js";
import type { PrismaClient, Prisma } from "@prisma/client";
import type DreemyClient from "../client";
import { NATIONALITIES, NATIONALITY_LIMIT, nationalityLabel, sheetNationality, type Nationality } from "../config/nationalities";
import { SELECTABLE_SKILL_IDS, starsFromCreationRoll, type RpPosition } from "../config/rp";
import { initialSheetProgress } from "./store";
import { rollDie } from "./dice";
import { withPlayerName, type PlayerGender } from "./sheetIdentity";
import { isFiniteNumber, isRecord } from "../functions/jsonGuards";

export class NationalityError extends Error {
    constructor(
        message: string,
        readonly chooseAgain = false,
    ) {
        super(message);
    }
}

const NATIONALITY_BANNER_FILE = "ficha-nationality.png";

const CONTINENTS = [
    { label: "África", codes: ["CD", "CI", "CV", "EG", "GH", "MA", "SN", "ZA"] },
    { label: "América", codes: ["AR", "BR", "CA", "CL", "CO", "EC", "MX", "PE", "US", "UY"] },
    { label: "Ásia", codes: ["IR", "JP", "KR", "QA", "SA"] },
    { label: "Europa", codes: ["AT", "BA", "BE", "CH", "DE", "ES", "FR", "HR", "IT", "NL", "NO", "PT", "RU", "SE", "GB-ENG", "GB-SCT"] },
    { label: "Oceania", codes: ["AU"] },
] as const satisfies readonly { label: string; codes: readonly Nationality["code"][] }[];

export function nationalityMenuIds(): string[] {
    return CONTINENTS.map(() => randomUUID());
}

export function nationalityPayload(ids: readonly string[], available: readonly Nationality[], error?: string) {
    const components = CONTINENTS.flatMap(({ label, codes }, index) => {
        const options = available
            .filter((country) => codes.some((code) => code === country.code))
            .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
            .map((country) => ({ label: nationalityLabel(country), value: country.code }));
        if (!options.length) return [];
        return [
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder().setCustomId(ids[index]).setPlaceholder(label).addOptions(options),
            ),
        ];
    });
    const description =
        error ??
        (components.length
            ? "Escolha uma seleção disponível no menu do continente. Sua nacionalidade será permanente."
            : "Todas as seleções estão lotadas. Abra `/ficha` novamente quando houver vagas.");

    return {
        embeds: [
            new EmbedBuilder()
                .setColor(0x304625)
                .setTitle("_〟◜﹕Escolha sua nacionalidade._")
                .setDescription(`> _➤ ${description}_`)
                .setImage(`attachment://${NATIONALITY_BANNER_FILE}`),
        ],
        components,
        files: [
            new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", NATIONALITY_BANNER_FILE), {
                name: NATIONALITY_BANNER_FILE,
            }),
        ],
        attachments: [],
    };
}

/** REST pagination: never count role.members, which may contain only a partial member cache.
 * Requires Server Members Intent enabled in the Developer Portal, but no new Gateway intents.
 */
async function countryRoleHolders(guild: Guild, roleIds: readonly string[]): Promise<Map<string, Set<string>>> {
    const holders = new Map(roleIds.map((roleId) => [roleId, new Set<string>()]));
    let after: string | undefined;
    for (;;) {
        const members = await guild.members.list({ limit: 1000, after, cache: false });
        for (const member of members.values()) {
            // Influencer não ocupa vaga de seleção, mesmo com o cargo do país.
            if (member.roles.cache.has(INFLUENCER_ROLE)) continue;
            for (const [roleId, users] of holders) {
                if (member.roles.cache.has(roleId)) users.add(member.id);
            }
        }
        if (members.size < 1000) return holders;
        const last = [...members.keys()].reduce((a, b) => (BigInt(a) > BigInt(b) ? a : b));
        if (after && BigInt(last) <= BigInt(after))
            throw new NationalityError("Não foi possível conferir todas as vagas. Tente novamente.");
        after = last;
    }
}

export async function countryRoleCount(guild: Guild, roleId: string): Promise<{ count: number; holders: Set<string> }> {
    const holders = (await countryRoleHolders(guild, [roleId])).get(roleId)!;
    return { count: holders.size, holders };
}

/** Retrato dos cargos de seleção de um servidor, tirado fora de qualquer transação. */
type Occupancy = { startedAt: number; roleIds: ReadonlySet<string>; holders: Map<string, Set<string>> };

/** A listagem de membros é paginada e cara; o retrato vale por este tempo para o menu e para a confirmação. */
export const OCCUPANCY_TTL_MS = 10_000;
/** Folga para a listagem do Discord ainda não refletir um cargo recém-entregue. */
const OCCUPANCY_LAG_MS = 5_000;
/** Espera máxima pelo lock entre processos; a transação não chama o Discord, então ela é curta. */
const CREATION_LOCK_TIMEOUT_MS = 8_000;
/** Espera máxima na fila do processo. A interação já foi adiada, então há folga além dos 3 s do Discord. */
export const CREATION_QUEUE_WAIT_MS = 30_000;
/** Acima disto a fila recusa na hora, para não acumular promessas sem limite. */
export const CREATION_QUEUE_MAX = 40;
const BUSY_MESSAGE = "Muitas fichas estão sendo concluídas agora. Tente confirmar sua habilidade novamente em instantes.";
const creationQueues = new Map<string, { tail: Promise<void>; waiting: number }>();

/**
 * Uma conclusão por vez para cada seleção, em ordem de chegada. Quem espera não abre transação,
 * então um surto de fichas não ocupa o pool de conexões do banco.
 */
async function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
    const queue = creationQueues.get(key) ?? { tail: Promise.resolve(), waiting: 0 };
    if (queue.waiting >= CREATION_QUEUE_MAX) throw new NationalityError(BUSY_MESSAGE);
    creationQueues.set(key, queue);
    const previous = queue.tail;
    let release!: () => void;
    queue.tail = previous.then(() => new Promise<void>((resolve) => (release = resolve)));
    queue.waiting++;
    let timer: NodeJS.Timeout | undefined;
    const arrived = await Promise.race([
        previous.then(() => true),
        new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), CREATION_QUEUE_WAIT_MS))),
    ]);
    clearTimeout(timer);
    try {
        // Quem desiste libera a própria vez; os seguintes continuam esperando quem está na frente.
        if (!arrived) throw new NationalityError(BUSY_MESSAGE);
        return await work();
    } finally {
        // `release` só existe depois que a vez anterior terminou; até lá a liberação fica agendada.
        void previous.then(() => release());
        if (--queue.waiting === 0 && creationQueues.get(key) === queue) creationQueues.delete(key);
    }
}
const occupancyCache = new Map<string, { expiresAt: number; value: Promise<Occupancy> }>();

async function loadOccupancy(guild: Guild): Promise<Occupancy> {
    const startedAt = Date.now();
    const roles = await guild.roles.fetch();
    const roleIds = NATIONALITIES.filter((country) => roles.has(country.roleId)).map((country) => country.roleId);
    return { startedAt, roleIds: new Set(roleIds), holders: await countryRoleHolders(guild, roleIds) };
}

/** Pedidos simultâneos compartilham uma única consulta ao Discord; falha não fica guardada. */
function guildOccupancy(guild: Guild): Promise<Occupancy> {
    const now = Date.now();
    const cached = occupancyCache.get(guild.id);
    if (cached && cached.expiresAt > now) return cached.value;
    for (const [id, entry] of occupancyCache) if (entry.expiresAt <= now) occupancyCache.delete(id);
    const value = loadOccupancy(guild);
    occupancyCache.set(guild.id, { expiresAt: now + OCCUPANCY_TTL_MS, value });
    value.catch(() => {
        if (occupancyCache.get(guild.id)?.value === value) occupancyCache.delete(guild.id);
    });
    return value;
}

export function resetNationalityOccupancy(): void {
    occupancyCache.clear();
    creationQueues.clear();
}

function isLockTimeout(error: unknown): boolean {
    const text = error instanceof Error ? error.message : "";
    const code = isRecord(error) && isRecord(error.meta) ? error.meta.code : undefined;
    // 55P03: lock_timeout do PostgreSQL. P2028: a transação não conseguiu conexão ou estourou o próprio limite.
    return code === "55P03" || text.includes("55P03") || text.includes("lock timeout") || (isRecord(error) && error.code === "P2028");
}

function vacancyError(error: unknown): string {
    const status = error && typeof error === "object" && "status" in error ? error.status : undefined;
    return status === 403
        ? "O Discord bloqueou a consulta de vagas. Peça à staff para conferir o Server Members Intent no Discord Developer Portal."
        : "Não foi possível conferir as vagas no Discord. Tente novamente em instantes.";
}

export async function availableNationalityPayload(guild: Guild, discordId: string, ids: readonly string[]) {
    try {
        const { roleIds, holders } = await guildOccupancy(guild);
        const available = NATIONALITIES.filter(({ roleId }) => {
            if (!roleIds.has(roleId)) return false;
            const users = holders.get(roleId)!;
            return users.size < NATIONALITY_LIMIT || users.has(discordId);
        });
        return nationalityPayload(ids, available);
    } catch (error) {
        console.error("[nationality] Falha ao consultar os membros:", error);
        return nationalityPayload(ids, [], `${vacancyError(error)} Abra \`/ficha\` para tentar novamente.`);
    }
}

type Tx = Prisma.TransactionClient;

/** Serializa a conferência de vagas e a reserva da entrega entre processos; a fila do processo já ordenou as locais. */
async function lockTurn(tx: Tx, turn: string): Promise<void> {
    await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${CREATION_LOCK_TIMEOUT_MS}ms`}, true)`;
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('dreemy:nationality'), hashtext(${turn}))`;
}

/** Lança NationalityError se a seleção não tem vaga para esta pessoa. Chamar com o lock da seleção. */
async function ensureCapacity(tx: Tx, guildId: string, country: Nationality, occupancy: Occupancy, discordId: string): Promise<void> {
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

type DeliveryState = "done" | "failed" | "uncertain";
/** `gone`: a pessoa não está mais no servidor; não há o que entregar. */
type Delivery = { state: DeliveryState; granted: boolean; gone: boolean; error?: unknown };

/** Entrega o cargo da seleção e tira os de outras seleções. Nunca lança; o resultado diz o que ficou feito. */
async function deliverRole(guild: Guild, country: Nationality, discordId: string): Promise<Delivery> {
    let granted = false;
    try {
        const member = await guild.members.fetch({ user: discordId, force: true });
        await member.roles.add(country.roleId, "Nacionalidade escolhida na criação da ficha");
        granted = true;
        const previousRoles = NATIONALITIES.filter((option) => option.roleId !== country.roleId && member.roles.cache.has(option.roleId));
        // An array uses a full role-set PATCH based on a stale cache in discord.js.
        // Individual DELETEs preserve the newly granted role and unrelated role changes.
        for (const previousRole of previousRoles) await member.roles.remove(previousRole.roleId, "Manter apenas a nacionalidade escolhida");
        return { state: "done", granted, gone: false };
    } catch (error) {
        const status = isRecord(error) ? Number(error.status) || 0 : 0;
        const gone = isRecord(error) && error.code === 10007; // Unknown Member
        // A definitive rejection made no grant. An ambiguous network outcome keeps its
        // temporary delivery reservation until a later attempt resolves the pending role.
        const definitive = granted || (status >= 400 && status < 500 && status !== 429);
        return { state: definitive ? "failed" : "uncertain", granted, gone, error };
    }
}

type DeliveryFields = {
    nationalityRolePending: boolean;
    nationalityRoleDeliveryState: "issuing" | DeliveryState;
    nationalityRoleDeliveredAt?: number;
    nationalityRoleIssuedAt?: number;
    nationalityRoleAttempts?: number;
    nationalityRoleRetryAt?: number;
};

/** Patch just delivery fields; preserve concurrent appearance/statistics edits. Só grava se a entrega ainda é a mesma. */
async function saveDelivery(db: PrismaClient | Tx, sheetUuid: string, deliveryId: string, fields: DeliveryFields): Promise<boolean> {
    const updated = await db.$executeRaw`UPDATE dreemyrp_sheets
        SET stats = stats::jsonb || ${JSON.stringify(fields)}::jsonb
        WHERE uuid = ${sheetUuid} AND stats->>'nationalityRoleDeliveryId' = ${deliveryId}`;
    return updated === 1;
}

/** Primeira nova tentativa um minuto depois; dobra a cada falha, até uma hora. */
export const ROLE_RETRY_BASE_MS = 60_000;
const ROLE_RETRY_CAP_MS = 60 * 60_000;
/** Depois disto o bot para de tentar e a pendência fica com a staff (cerca de 7 horas no total). */
export const ROLE_RETRY_MAX_ATTEMPTS = 12;
/** Entrega em `issuing` mais nova que isto ainda pode estar sendo feita pela própria criação da ficha. */
const ROLE_ISSUING_GRACE_MS = 2 * 60_000;

export function roleRetryDelayMs(attempts: number): number {
    return Math.min(ROLE_RETRY_CAP_MS, ROLE_RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1));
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
