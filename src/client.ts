import { Client, ClientOptions, Collection } from "discord.js";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import Command from "./controllers/commandStructure";
import { emptyCatalog, type Catalog } from "./types/player";

/** Aceita .ts quando o bot corre via tsx (npm run dev) e .js no build compilado. */
function isLoadableModule(fileName: string): boolean {
    if (fileName.endsWith(".d.ts")) return false;
    return fileName.endsWith(".js") || fileName.endsWith(".ts");
}

export default class DreemyClient extends Client {
    public readonly slash_commands = new Collection<string, Command>();
    public catalog: Catalog = emptyCatalog();

    constructor(
        options: ClientOptions,
        public readonly prisma: PrismaClient,
    ) {
        super(options);
    }

    public async loadDiscordEvents(directory: string): Promise<void> {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            if (!entry.isFile() || !isLoadableModule(entry.name)) continue;
            const module = require(path.join(directory, entry.name)) as {
                default: new (client: DreemyClient) => { execute(...args: unknown[]): Promise<void> };
            };
            const event = new module.default(this);
            const eventName = path.basename(entry.name, path.extname(entry.name));
            this.on(eventName, (...args) => {
                void event.execute(...args).catch((error: unknown) => {
                    console.error(`Erro no evento ${eventName}:`, error);
                });
            });
        }
    }

    public async loadDiscordCommands(directory: string): Promise<void> {
        for (const category of await readdir(directory, { withFileTypes: true })) {
            if (!category.isDirectory() || category.name.startsWith("_")) continue;
            const categoryPath = path.join(directory, category.name);
            for (const entry of await readdir(categoryPath, { withFileTypes: true })) {
                if (!entry.isFile() || !isLoadableModule(entry.name) || entry.name.startsWith("_")) continue;
                const module = require(path.join(categoryPath, entry.name)) as { default: new () => Command };
                if (typeof module.default !== "function") continue;
                const command = new module.default() as Command;
                if (!(command instanceof Command)) continue;
                this.slash_commands.set(command.name, command);
            }
        }
    }
}
