import { PermissionFlagsBits, PermissionsBitField } from "discord.js";
import type DreemyClient from "../client";

export async function isUserBlacklisted(client: DreemyClient, userId: string): Promise<boolean> {
    const user = await client.prisma.dreemycards_users.findUnique({
        where: { id: userId },
        select: { blacklist: true },
    });
    return user?.blacklist === true;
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
