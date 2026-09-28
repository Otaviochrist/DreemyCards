import type DreemyClient from "../client";

export async function isUserBlacklisted(client: DreemyClient, userId: string): Promise<boolean> {
    const user = await client.prisma.dreemycards_users.findUnique({
        where: { id: userId },
        select: { blacklist: true },
    });
    return user?.blacklist === true;
}

export function isConfiguredAdminGuild(guildId: string | null): boolean {
    const configuredGuildId = process.env.DISCORD_GUILD_ID;
    return Boolean(configuredGuildId && guildId === configuredGuildId);
}
