import { PermissionFlagsBits, type ChatInputCommandInteraction } from "discord.js";
import type DreemyClient from "../client";

export async function isUserBlacklisted(client: DreemyClient, userId: string): Promise<boolean> {
    const user = await client.prisma.dreemycards_users.findUnique({
        where: { id: userId },
        select: { blacklist: true },
    });
    return user?.blacklist === true;
}

/** Servidores de administração: `DISCORD_GUILD_ID` e, opcionalmente, `ADMIN_GUILD_IDS` (separados por vírgula). */
export function adminGuildIds(): Set<string> {
    const ids = [process.env.DISCORD_GUILD_ID, ...(process.env.ADMIN_GUILD_IDS ?? "").split(",")]
        .map((id) => id?.trim())
        .filter((id): id is string => Boolean(id));
    return new Set(ids);
}

export function isConfiguredAdminGuild(guildId: string | null): boolean {
    return Boolean(guildId && adminGuildIds().has(guildId));
}

export function isAdminInteraction(interaction: ChatInputCommandInteraction): boolean {
    return isConfiguredAdminGuild(interaction.guildId) && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) === true;
}
