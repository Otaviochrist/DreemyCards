import "dotenv/config";
import { ApplicationCommandType, REST, Routes, type APIApplicationCommand } from "discord.js";
import { readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type Command from "./controllers/commandStructure";
import { validateDeployEnvironment } from "./security/env";

function requireEnv(): { token: string; clientId: string; guildId?: string } {
    return validateDeployEnvironment();
}

async function loadCommands(directory: string): Promise<Command[]> {
    const commands: Command[] = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name.startsWith("_")) continue;
        const filePath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            commands.push(...(await loadCommands(filePath)));
            continue;
        }
        if (!entry.name.endsWith(".ts") && !entry.name.endsWith(".js")) continue;
        const module = await import(pathToFileURL(filePath).href);
        if (typeof module.default !== "function") continue;
        commands.push(new module.default() as Command);
    }
    return commands;
}

async function main(): Promise<void> {
    const { token, clientId, guildId } = requireEnv();
    const commands = await loadCommands(path.resolve("src", "commands"));
    const rest = new REST({ version: "10" }).setToken(token);
    const body = commands.map((command) => command.builder.toJSON());

    if (!guildId) {
        console.log(`Registrando ${commands.length} comando(s) globalmente...`);
        const registered = await rest.put(Routes.applicationCommands(clientId), { body });
        console.log(`${Array.isArray(registered) ? registered.length : commands.length} comando(s) registrado(s).`);
        return;
    }

    const guilds = (await rest.get(Routes.userGuilds())) as { id: string; name: string }[];
    const targets = guilds.some((guild) => guild.id === guildId) ? guilds : [{ id: guildId, name: guildId }, ...guilds];
    for (const guild of targets) {
        console.log(`Registrando ${commands.length} comando(s) em ${guild.name}...`);
        const registered = await rest.put(Routes.applicationGuildCommands(clientId, guild.id), { body });
        console.log(`${Array.isArray(registered) ? registered.length : commands.length} comando(s) registrado(s).`);
    }

    // Um registro global de uma implantação antiga sobrevive ao PUT por servidor.
    const global = (await rest.get(Routes.applicationCommands(clientId))) as APIApplicationCommand[];
    const retired = global.find((command) => command.type === ApplicationCommandType.ChatInput && command.name === "listar-ids-paises");
    if (retired) await rest.delete(Routes.applicationCommand(clientId, retired.id));
}

main().catch((error: unknown) => {
    console.error("Falha ao registrar comandos:", error);
    process.exitCode = 1;
});
