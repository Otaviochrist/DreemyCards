import "dotenv/config";
import { REST, Routes } from "discord.js";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type Command from "./controllers/commandStructure";

const token = process.env.DISCORD_TOKEN ?? process.env.MAIN_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;

if (!token || !clientId) {
  throw new Error("DISCORD_TOKEN/MAIN_TOKEN e DISCORD_CLIENT_ID são obrigatórios para npm run deploy.");
}

async function loadCommands(directory: string): Promise<Command[]> {
  const commands: Command[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith("_")) continue;
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      commands.push(...await loadCommands(filePath));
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
  const commands = await loadCommands(path.resolve("src", "commands"));
  const rest = new REST({ version: "10" }).setToken(token);
  const route = guildId
    ? Routes.applicationGuildCommands(clientId, guildId)
    : Routes.applicationCommands(clientId);

  console.log(`A registar ${commands.length} comando(s) ${guildId ? "no servidor" : "globalmente"}...`);
  const registered = await rest.put(route, { body: commands.map((command) => command.builder.toJSON()) });
  console.log(`${Array.isArray(registered) ? registered.length : commands.length} comando(s) registado(s).`);
}

main().catch((error: unknown) => {
  console.error("Falha ao registar comandos:", error);
  process.exitCode = 1;
});
