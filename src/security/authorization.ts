import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import type { PrismaClient } from "@prisma/client";
import type DreemyClient from "../client";

type BlacklistDb = Pick<PrismaClient, "dreemysecurity_blacklist" | "dreemycards_users" | "$transaction">;

/**
 * Fonte única do bloqueio: `dreemysecurity_blacklist`, por Discord ID.
 * Não depende de a pessoa ter time de cartas, ficha de RP ou carteira.
 */
export async function isUserBlacklisted(client: DreemyClient, userId: string): Promise<boolean> {
    const row = await client.prisma.dreemysecurity_blacklist.findUnique({ where: { discordId: userId }, select: { discordId: true } });
    return row !== null;
}

/**
 * Bloqueia ou libera um Discord ID. Mantém o campo legado `dreemycards_users.blacklist` em dia
 * para quem tem time de cartas. Devolve `false` quando a pessoa já estava no estado pedido.
 */
export async function setUserBlacklisted(db: BlacklistDb, targetId: string, blocked: boolean, actorId: string): Promise<boolean> {
    return db.$transaction(async (tx) => {
        const current = await tx.dreemysecurity_blacklist.findUnique({ where: { discordId: targetId }, select: { discordId: true } });
        if (blocked) {
            await tx.dreemysecurity_blacklist.upsert({
                where: { discordId: targetId },
                create: { discordId: targetId, actorId },
                update: {},
            });
        } else {
            await tx.dreemysecurity_blacklist.deleteMany({ where: { discordId: targetId } });
        }
        await tx.dreemycards_users.updateMany({ where: { id: targetId, blacklist: !blocked }, data: { blacklist: blocked } });
        return (current !== null) !== blocked;
    });
}

/**
 * Copia para a tabela nova os bloqueios gravados antes dela existir (`dreemycards_users.blacklist`).
 * Idempotente; roda na inicialização. Liberar alguém também zera o campo legado, então a cópia não refaz um bloqueio removido.
 */
export async function importLegacyBlacklist(db: Pick<PrismaClient, "dreemysecurity_blacklist" | "dreemycards_users">): Promise<number> {
    const legacy = await db.dreemycards_users.findMany({ where: { blacklist: true }, select: { id: true } });
    if (!legacy.length) return 0;
    const created = await db.dreemysecurity_blacklist.createMany({
        data: legacy.map((user) => ({ discordId: user.id, actorId: "legacy" })),
        skipDuplicates: true,
    });
    return created.count;
}

export function isDiscordSnowflake(value: string | null | undefined): value is string {
    return typeof value === "string" && /^\d{10,}$/.test(value.trim());
}

/** Servidores de administração: `DISCORD_GUILD_ID` e, opcionalmente, `ADMIN_GUILD_IDS` (separados por vírgula). */
function isSnowflake(value: string | null | undefined): value is string {
    return isDiscordSnowflake(value);
}

export function adminGuildIds(): Set<string> {
    const ids = [process.env.DISCORD_GUILD_ID, ...(process.env.ADMIN_GUILD_IDS ?? "").split(",")]
        .map((id) => id?.trim())
        .filter((id): id is string => isSnowflake(id));
    return new Set(ids);
}

export function isConfiguredAdminGuild(guildId: string | null): boolean {
    return Boolean(guildId && isSnowflake(guildId) && adminGuildIds().has(guildId));
}

/** Aceita qualquer interação de guild (slash command, botão, select, modal). */
export function isAdminInteraction(interaction: {
    guildId: string | null;
    memberPermissions: Readonly<PermissionsBitField> | null;
}): boolean {
    return isConfiguredAdminGuild(interaction.guildId) && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) === true;
}
