function isNonEmpty(value: string | undefined): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

export function validateRuntimeEnvironment(): { token: string; databaseUrl: string; redisUrl?: string } {
    const token = process.env.DISCORD_TOKEN ?? process.env.MAIN_TOKEN;
    const databaseUrl = process.env.DATABASE_URL;
    const redisUrl = process.env.REDIS_URL;

    if (!isNonEmpty(token)) {
        throw new Error("Falta a variável de ambiente DISCORD_TOKEN ou MAIN_TOKEN.");
    }
    if (!isNonEmpty(databaseUrl)) {
        throw new Error("Falta a variável de ambiente DATABASE_URL.");
    }
    if (redisUrl !== undefined && redisUrl.trim() !== "" && !/^rediss?:\/\//i.test(redisUrl.trim())) {
        throw new Error("REDIS_URL deve iniciar com redis:// ou rediss://.");
    }

    return { token: token.trim(), databaseUrl: databaseUrl.trim(), redisUrl: redisUrl?.trim() || undefined };
}

export function validateDeployEnvironment(): { token: string; clientId: string; guildId?: string } {
    const token = process.env.DISCORD_TOKEN ?? process.env.MAIN_TOKEN;
    const clientId = process.env.DISCORD_CLIENT_ID?.trim();
    const guildId = process.env.DISCORD_GUILD_ID?.trim() || undefined;

    if (!isNonEmpty(token)) {
        throw new Error("Falta a variável de ambiente DISCORD_TOKEN ou MAIN_TOKEN para deploy.");
    }
    if (!isNonEmpty(clientId)) {
        throw new Error("Falta a variável de ambiente DISCORD_CLIENT_ID para deploy.");
    }
    if (!/^\d{10,20}$/.test(clientId)) {
        throw new Error("DISCORD_CLIENT_ID deve ser o ID numérico da aplicação no Discord Developer Portal.");
    }
    if (guildId !== undefined && !/^\d{10,}$/.test(guildId)) {
        throw new Error("DISCORD_GUILD_ID deve ser um identificador válido de servidor Discord.");
    }

    return { token: token.trim(), clientId: clientId.trim(), guildId };
}
