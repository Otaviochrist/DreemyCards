import "dotenv/config";
import { GatewayIntentBits } from "discord.js";
import path from "node:path";
import DreemyClient from "./client";
import { connect, prisma } from "./controllers/databaseProvider";
import { cards2client } from "./controllers/playersManager";

const token = process.env.DISCORD_TOKEN ?? process.env.MAIN_TOKEN;
if (!token) throw new Error("DISCORD_TOKEN ou MAIN_TOKEN não foi definido.");

process.on("unhandledRejection", (reason: unknown) => {
    console.error("[process] promessa rejeitada sem tratamento:", reason);
});
process.on("uncaughtException", (error: Error) => {
    console.error("[process] exceção não capturada:", error);
});

async function main(): Promise<void> {
    await connect();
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
    await client.login(token);
}

main().catch(async (error: unknown) => {
    console.error("Falha ao iniciar o bot:", error);
    await prisma.$disconnect();
    process.exitCode = 1;
});
