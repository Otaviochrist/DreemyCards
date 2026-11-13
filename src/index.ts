import "dotenv/config";
import { initializeWallets } from "./economy/wallet";
import { initializeClubs } from "./economy/clubs";
import { importLegacyBlacklist } from "./security/authorization";
import { GatewayIntentBits } from "discord.js";
import path from "node:path";
import DreemyClient from "./client";
import { connect, prisma } from "./controllers/databaseProvider";
import { cards2client } from "./controllers/playersManager";
import { validateRuntimeEnvironment } from "./security/env";
import { closeRateLimitRedis } from "./security/rateLimit.redis";
import { installShutdown } from "./shutdown";

const { token } = validateRuntimeEnvironment();

process.on("unhandledRejection", (reason: unknown) => {
    console.error("[process] promessa rejeitada sem tratamento:", reason);
});
// Registra o diagnóstico sem impedir a saída fatal e o reinício pelo supervisor.
process.on("uncaughtExceptionMonitor", (error: Error) => {
    console.error("[process] exceção não capturada:", error);
});

async function main(): Promise<void> {
    await connect();
    await initializeWallets(prisma);
    await initializeClubs(prisma);
    await importLegacyBlacklist(prisma);
    const client = new DreemyClient(
        {
            intents: [GatewayIntentBits.Guilds],
            // Nomes de time vêm do usuário; nenhuma menção dispara ping sem liberação explícita.
            allowedMentions: { parse: [], repliedUser: false },
        },
        prisma,
    );
    await cards2client(client);
    await client.loadDiscordEvents(path.resolve(__dirname, "events"));
    await client.loadDiscordCommands(path.resolve(__dirname, "commands"));
    installShutdown([
        { name: "Discord", run: () => client.destroy() },
        { name: "Redis", run: closeRateLimitRedis },
        { name: "banco de dados", run: () => prisma.$disconnect() },
    ]);
    await client.login(token);
}

main().catch(async (error: unknown) => {
    console.error("Falha ao iniciar o bot:", error);
    await prisma.$disconnect();
    process.exitCode = 1;
});
