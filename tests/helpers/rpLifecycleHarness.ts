import { Collection } from "discord.js";
import { Prisma } from "@prisma/client";
import type DreemyClient from "../../src/client";
import { isRecord } from "../../src/functions/jsonGuards";
import { readStreetState } from "../../src/rp/stateJson";
import { emptyDice } from "../../src/rp/types";

type Row = Record<string, unknown>;
type Query = { where?: Row; data?: Row; create?: Row; update?: Row; orderBy?: Row; take?: number; _sum?: Row };
type Tables = Record<string, Row[]>;

function matches(value: unknown, condition: unknown): boolean {
    if (condition === undefined) return true;
    if ([Prisma.AnyNull, Prisma.JsonNull, Prisma.DbNull].some((sentinel) => String(sentinel) === String(condition))) return value == null;
    if (condition instanceof Date) return value instanceof Date && value.getTime() === condition.getTime();
    if (!isRecord(condition)) return value === condition;
    if ("path" in condition && Array.isArray(condition.path)) {
        let nested = value;
        for (const key of condition.path) nested = isRecord(nested) ? nested[String(key)] : undefined;
        const rest = { ...condition };
        delete rest.path;
        return matches(nested, rest);
    }
    for (const [key, expected] of Object.entries(condition)) {
        if (key === "equals") {
            if (!matches(value, expected)) return false;
        } else if (key === "in") {
            if (!Array.isArray(expected) || !expected.some((item) => matches(value, item))) return false;
        } else if (key === "notIn") {
            if (Array.isArray(expected) && expected.some((item) => matches(value, item))) return false;
        } else if (key === "not") {
            if (matches(value, expected)) return false;
        } else if (["lt", "lte", "gt", "gte"].includes(key)) {
            const a = value instanceof Date ? value.getTime() : Number(value);
            const b = expected instanceof Date ? expected.getTime() : Number(expected);
            if (
                value == null ||
                (key === "lt" && !(a < b)) ||
                (key === "lte" && !(a <= b)) ||
                (key === "gt" && !(a > b)) ||
                (key === "gte" && !(a >= b))
            )
                return false;
        } else if (key === "AND") {
            if (!(Array.isArray(expected) ? expected : [expected]).every((item) => matches(value, item))) return false;
        } else if (key === "OR") {
            if (!Array.isArray(expected) || !expected.some((item) => matches(value, item))) return false;
        } else if (key === "NOT") {
            if ((Array.isArray(expected) ? expected : [expected]).some((item) => matches(value, item))) return false;
        } else if (isRecord(value) && key in value) {
            if (!matches(value[key], expected)) return false;
        } else if (key.includes("_") && isRecord(expected)) {
            if (!matches(value, expected)) return false;
        } else if (!matches(undefined, expected)) return false;
    }
    return true;
}

/** Fake persistente: filtra queries, copia leituras, aplica CAS e rollback; não emula isolamento do PostgreSQL. */
export function lifecycleHarness() {
    let tables: Tables = {};
    let revision = 0;
    let failure: { operation: string; error: Error } | undefined;
    const messages = new Collection<string, ReturnType<typeof makeMessage>>();
    const makeMessage = (id: string, payload: Row = {}) => ({
        id,
        author: { id: "bot" },
        createdTimestamp: Date.now(),
        embeds: (Array.isArray(payload.embeds) ? payload.embeds : []).map((embed) =>
            isRecord(embed) && typeof embed.toJSON === "function" ? embed.toJSON() : embed,
        ),
        edit: jest.fn(async () => undefined),
    });
    const send = jest.fn(async (payload: Row) => {
        const message = makeMessage(`message-${messages.size + 1}`, payload);
        messages.set(message.id, message);
        return message;
    });
    const channel = {
        guildId: "guild",
        isSendable: () => true,
        isTextBased: () => true,
        send,
        messages: {
            fetch: jest.fn(async (input: unknown) => (typeof input === "string" ? messages.get(input) : messages)),
        },
    };
    const defaults = () => ({ uuid: `record-${++revision}`, createdAt: new Date(), updatedAt: new Date(Date.now() + revision) });
    function data(row: Row, patch: Row) {
        for (const [key, value] of Object.entries(patch)) {
            if (isRecord(value) && typeof value.increment === "bigint") {
                const previous = row[key];
                row[key] = (typeof previous === "bigint" ? previous : 0n) + value.increment;
            } else if (isRecord(value) && typeof value.decrement === "bigint") {
                const previous = row[key];
                row[key] = (typeof previous === "bigint" ? previous : 0n) - value.decrement;
            } else if (isRecord(value) && "increment" in value) row[key] = Number(row[key] ?? 0) + Number(value.increment);
            else if (isRecord(value) && "decrement" in value) row[key] = Number(row[key] ?? 0) - Number(value.decrement);
            else row[key] = structuredClone(value);
        }
        row.updatedAt = new Date(Date.now() + ++revision);
        return row;
    }
    function models(getTables: () => Tables) {
        return new Proxy({} as Row, {
            get(_target, model: string) {
                if (model === "$queryRaw") return async () => [{ locked: true }];
                return new Proxy({} as Row, {
                    get(_model, operation: string) {
                        return async (args: Query = {}) => {
                            if (failure?.operation === `${model}.${operation}`) {
                                const error = failure.error;
                                failure = undefined;
                                throw error;
                            }
                            const db = getTables();
                            const rows = (db[model] ??= []);
                            const selected = rows.filter((row) => matches(row, args.where ?? {}));
                            if (args.orderBy) {
                                const [key, direction] = Object.entries(args.orderBy)[0];
                                selected.sort((a, b) => {
                                    const left = a[key] instanceof Date ? a[key].getTime() : String(a[key]);
                                    const right = b[key] instanceof Date ? b[key].getTime() : String(b[key]);
                                    return (left < right ? -1 : left > right ? 1 : 0) * (direction === "desc" ? -1 : 1);
                                });
                            }
                            if (operation === "findMany") return structuredClone(args.take ? selected.slice(0, args.take) : selected);
                            if (operation === "count") return selected.length;
                            if (operation === "aggregate") {
                                const sums = Object.keys(args._sum ?? {}).map((key) => [
                                    key,
                                    selected.length
                                        ? selected.reduce((total, row) => total + (typeof row[key] === "bigint" ? row[key] : 0n), 0n)
                                        : null,
                                ]);
                                return { _sum: Object.fromEntries(sums) };
                            }
                            if (operation === "findFirst" || operation === "findUnique") return structuredClone(selected[0] ?? null);
                            if (operation === "findUniqueOrThrow" || operation === "findFirstOrThrow") {
                                if (!selected[0]) throw new Error(`Missing ${model}`);
                                return structuredClone(selected[0]);
                            }
                            if (operation === "create" || (operation === "upsert" && !selected.length)) {
                                const row = {
                                    ...defaults(),
                                    ...(model === "dreemyrp_street_matches"
                                        ? { status: "lobby", awayCaptain: null, awayPlayers: [], state: {}, competitionFixtureId: null }
                                        : {}),
                                    ...(model === "dreemyeconomy_offers"
                                        ? {
                                              status: "pending",
                                              revision: 0,
                                              counterBy: null,
                                              sellerAccepted: false,
                                              playerAccepted: false,
                                              buyerAccepted: true,
                                          }
                                        : {}),
                                    ...(model === "dreemyeconomy_contracts" ? { endedAt: null, validUntil: null } : {}),
                                    ...(model === "dreemyrp_members" ? { joinedAt: new Date(), leftAt: null, role: "player" } : {}),
                                    ...(model === "dreemyeconomy_loans" ? { returnedAt: null } : {}),
                                    ...structuredClone(operation === "upsert" ? args.create : args.data),
                                };
                                rows.push(row);
                                return structuredClone(row);
                            }
                            if (operation === "update" || operation === "upsert") {
                                if (!selected[0]) throw new Error(`Missing ${model}`);
                                return structuredClone(data(selected[0], (operation === "upsert" ? args.update : args.data) ?? {}));
                            }
                            if (operation === "updateMany") {
                                for (const row of selected) data(row, args.data ?? {});
                                return { count: selected.length };
                            }
                            throw new Error(`Unsupported fake operation: ${model}.${operation}`);
                        };
                    },
                });
            },
        });
    }
    const root = models(() => tables);
    const prisma = new Proxy(root, {
        get(target, key: string) {
            if (key === "$transaction")
                return async (run: (tx: unknown) => Promise<unknown>) => {
                    const next = structuredClone(tables);
                    const result = await run(models(() => next));
                    tables = next;
                    return result;
                };
            return target[key];
        },
        has(_target, key) {
            return key === "$transaction";
        },
    });
    const client = () => ({ prisma, channels: { fetch: async () => channel }, user: { id: "bot" } }) as unknown as DreemyClient;
    function seed(model: string, row: Row) {
        const saved = { ...defaults(), ...structuredClone(row) };
        (tables[model] ??= []).push(saved);
        return saved.uuid as string;
    }
    function interaction(userId = "a", customId = "") {
        return {
            user: { id: userId },
            guildId: "guild",
            channelId: "channel",
            customId,
            deferred: true,
            replied: false,
            options: { getSubcommand: () => "status", getUser: () => null, getInteger: () => 0 },
            isButton: () => true,
            isUserSelectMenu: () => false,
            reply: jest.fn(async (payload: Row) => ({ resource: { message: await send(payload) } })),
            editReply: jest.fn(async (_payload: Row) => undefined),
            update: jest.fn(async (_payload: Row) => undefined),
            followUp: jest.fn(async (_payload: Row) => undefined),
            fetchReply: jest.fn(async () => makeMessage("human-attack")),
        };
    }
    return {
        client,
        seed,
        send,
        channel,
        interaction,
        rows: (model: string) => structuredClone(tables[model] ?? []),
        patch: (model: string, uuid: string, patch: Row) =>
            data(
                tables[model].find((row) => row.uuid === uuid)!,
                patch,
            ),
        failNext: (operation: string) => (failure = { operation, error: new Error(`Injected failure: ${operation}`) }),
        street: (uuid: string) => {
            const row = tables.dreemyrp_street_matches?.find((row) => row.uuid === uuid);
            const state = readStreetState(structuredClone(row?.state), `test:${uuid}`);
            if (!state) throw new Error(`Invalid test match: ${uuid}`);
            return state;
        },
        player: (id: string) =>
            seed("dreemyrp_sheets", {
                uuid: `sheet-${id}`,
                discordId: id,
                position: "mc",
                skillId: "passe_acucarado",
                dice: emptyDice(),
                trained: ["passe"],
                fintas: 3,
                injuryGames: 0,
                xp: 0,
                officialStreak: 0,
                stats: {},
            }),
    };
}
