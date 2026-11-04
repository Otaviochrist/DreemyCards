import { randomUUID } from "node:crypto";
import { ActionRowBuilder, EmbedBuilder, StringSelectMenuBuilder, type Guild } from "discord.js";
import type { PrismaClient, Prisma } from "@prisma/client";
import { NATIONALITIES, NATIONALITY_LIMIT, nationalityLabel, sheetNationality, type Nationality } from "../config/nationalities";
import { RP_SKILLS, starsFromCreationRoll, type RpPosition } from "../config/rp";
import { initialSheetProgress } from "./store";
import { rollDie } from "./dice";
import { withPlayerName } from "./sheetIdentity";

export class NationalityError extends Error {
    constructor(
        message: string,
        readonly chooseAgain = false,
    ) {
        super(message);
    }
}

export function nationalityPayload(ids: [string, string]) {
    return {
        embeds: [
            new EmbedBuilder()
                .setColor(0x3498db)
                .setTitle("Escolha sua nacionalidade")
                .setDescription(
                    `Até ${NATIONALITY_LIMIT} membros com o cargo por seleção. A escolha é permanente e define sua seleção para futuras competições.`,
                ),
        ],
        components: ids.map((id, page) =>
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(id)
                    .setPlaceholder(`Seleções · ${page + 1}/2`)
                    .addOptions(
                        NATIONALITIES.slice(page * 20, (page + 1) * 20).map((country) => ({
                            label: nationalityLabel(country),
                            value: country.code,
                        })),
                    ),
            ),
        ),
        files: [],
        attachments: [],
    };
}

/** REST pagination: never count role.members, which may contain only a partial member cache.
 * Requires Server Members Intent enabled in the Developer Portal, but no new Gateway intents.
 */
export async function countryRoleCount(guild: Guild, roleId: string): Promise<{ count: number; holders: Set<string> }> {
    const holders = new Set<string>();
    let after: string | undefined;
    for (;;) {
        const members = await guild.members.list({ limit: 1000, after, cache: false });
        for (const member of members.values()) if (member.roles.cache.has(roleId)) holders.add(member.id);
        if (members.size < 1000) return { count: holders.size, holders };
        const last = [...members.keys()].reduce((a, b) => (BigInt(a) > BigInt(b) ? a : b));
        if (after && BigInt(last) <= BigInt(after))
            throw new NationalityError("Não foi possível conferir todas as vagas. Tente novamente.");
        after = last;
    }
}

type Creation = { discordId: string; name: string; position: RpPosition; skillId: string };

export async function createNationalSheet(db: PrismaClient, guild: Guild | null, country: Nationality | null, input: Creation) {
    if (!Object.hasOwn(RP_SKILLS, input.skillId)) throw new NationalityError("Escolha uma habilidade válida.");
    const progress = initialSheetProgress(input.position);
    const deliveryId = country ? randomUUID() : null;
    const sheet = await db.$transaction(
        async (tx) => {
            if (country) {
                if (!guild) throw new NationalityError("Escolha sua seleção no servidor do Dreemy.");
                // Serialize capacity checks and durable delivery reservations across processes.
                // No Discord role mutation happens before this transaction commits.
                const locks = await tx.$queryRaw<
                    { locked: boolean }[]
                >`SELECT pg_try_advisory_xact_lock(hashtext('dreemy:nationality'), hashtext(${guild.id})) AS locked`;
                if (!locks[0]?.locked)
                    throw new NationalityError("Outra ficha está sendo concluída. Tente confirmar sua habilidade novamente.");
            }
            const existing = await tx.dreemyrp_sheets.findUnique({ where: { discordId: input.discordId } });
            if (existing?.skillId) throw new NationalityError("Você já tem ficha neste Discord.");
            const previous = sheetNationality(existing?.stats);
            if (previous && previous.code !== country?.code)
                throw new NationalityError("A nacionalidade da sua ficha não pode ser alterada.");
            if (country && guild) {
                const roles = await guild.roles.fetch();
                if (!NATIONALITIES.some((option) => roles.has(option.roleId)))
                    throw new NationalityError("Essas seleções pertencem a outro servidor.");
                let occupancy;
                try {
                    occupancy = await countryRoleCount(guild, country.roleId);
                } catch (error) {
                    console.error("[nationality] Falha ao consultar os membros:", error);
                    throw new NationalityError(
                        "Não foi possível conferir as vagas. A staff precisa habilitar Server Members Intent no Discord Developer Portal. Tente novamente depois.",
                    );
                }
                if (!occupancy.holders.has(input.discordId)) {
                    if (occupancy.count >= NATIONALITY_LIMIT)
                        throw new NationalityError(
                            `${nationalityLabel(country)} está lotada (${NATIONALITY_LIMIT}/${NATIONALITY_LIMIT}). Escolha outra seleção.`,
                            true,
                        );
                    const deliveries = await tx.dreemyrp_sheets.findMany({
                        where: {
                            AND: [
                                { stats: { path: ["nationalityGuildId"], equals: guild.id } },
                                { stats: { path: ["nationality"], equals: country.code } },
                                {
                                    OR: [
                                        { stats: { path: ["nationalityRoleDeliveryState"], equals: "issuing" } },
                                        { stats: { path: ["nationalityRoleDeliveryState"], equals: "uncertain" } },
                                    ],
                                },
                            ],
                        },
                        select: { discordId: true },
                    });
                    const inFlight = deliveries.filter(
                        (delivery) => delivery.discordId !== input.discordId && !occupancy.holders.has(delivery.discordId),
                    ).length;
                    if (occupancy.count + inFlight >= NATIONALITY_LIMIT)
                        throw new NationalityError(
                            "As últimas vagas desta seleção têm entregas de cargo em andamento. Tente novamente ou procure a staff.",
                        );
                }
            }
            const stats = withPlayerName(existing?.stats, input.name);
            if (country)
                Object.assign(stats, {
                    nationality: country.code,
                    nationalityGuildId: guild!.id,
                    nationalityRolePending: true,
                    nationalityRoleDeliveryId: deliveryId,
                    nationalityRoleDeliveryState: "issuing",
                });
            const data = {
                position: input.position,
                skillId: input.skillId,
                dice: progress.dice as unknown as Prisma.InputJsonValue,
                trained: progress.trained,
                stats: stats as unknown as Prisma.InputJsonValue,
            };
            const sheet = existing
                ? await tx.dreemyrp_sheets.update({ where: { uuid: existing.uuid }, data })
                : await tx.dreemyrp_sheets.create({
                      data: { ...data, discordId: input.discordId, fintas: starsFromCreationRoll(rollDie(12)) },
                  });
            return sheet;
        },
        { timeout: 60_000, maxWait: 5_000 },
    );
    if (!country || !guild) return { sheet, rolePending: false };
    // The sheet is already committed. Discord errors can never roll back its identity.
    let rolePending = true;
    let granted = false;
    let deliveryState = "uncertain";
    try {
        const member = await guild.members.fetch({ user: input.discordId, force: true });
        await member.roles.add(country.roleId, "Nacionalidade escolhida na criação da ficha");
        granted = true;
        const previousRoles = NATIONALITIES.filter((option) => option.roleId !== country.roleId && member.roles.cache.has(option.roleId));
        // An array uses a full role-set PATCH based on a stale cache in discord.js.
        // Individual DELETEs preserve the newly granted role and unrelated role changes.
        for (const previousRole of previousRoles) await member.roles.remove(previousRole.roleId, "Manter apenas a nacionalidade escolhida");
        rolePending = false;
        deliveryState = "done";
    } catch (error) {
        const status = error && typeof error === "object" && "status" in error ? Number(error.status) : 0;
        // A definitive rejection made no grant. An ambiguous network outcome keeps its
        // temporary delivery reservation until staff resolves the pending role.
        if (granted || (status >= 400 && status < 500 && status !== 429)) deliveryState = "failed";
        console.error("[nationality] Ficha salva; sincronização do cargo pendente:", error);
    }
    try {
        // Patch just delivery fields; preserve concurrent appearance/statistics edits.
        const updated = await db.$executeRaw`UPDATE dreemyrp_sheets
            SET stats = stats::jsonb || jsonb_build_object(
                'nationalityRolePending', ${rolePending}::boolean,
                'nationalityRoleDeliveryState', ${deliveryState}::text)
            WHERE uuid = ${sheet.uuid} AND stats->>'nationalityRoleDeliveryId' = ${deliveryId}`;
        if (updated !== 1) rolePending = true;
    } catch (error) {
        rolePending = true;
        console.error("[nationality] Falha ao atualizar o estado da entrega; ficha preservada:", error);
    }
    return { sheet, rolePending };
}
