import { Client, ClientOptions, Collection } from "discord.js";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import Command from "./controllers/commandStructure";

export default class DreemyClient extends Client {
    public readonly slash_commands = new Collection<string, Command>();
    public jogadores: any;

    constructor(options: ClientOptions, public readonly prisma: PrismaClient) {
        super(options);
        this.jogadores = {};
    }

    public async loadDiscordEvents(directory: string): Promise<void> {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
            const module = require(path.join(directory, entry.name)) as {
                default: new (client: DreemyClient) => { execute(...args: unknown[]): Promise<void> };
            };
            const event = new module.default(this);
            this.on(path.basename(entry.name, ".js"), (...args) => {
                void event.execute(...args).catch((error: unknown) => {
                    console.error(`Erro no evento ${path.basename(entry.name, ".js")}:`, error);
                });
            });
        }
    }

    public async loadDiscordCommands(directory: string): Promise<void> {
        for (const category of await readdir(directory, { withFileTypes: true })) {
            if (!category.isDirectory() || category.name.startsWith("_")) continue;
            const categoryPath = path.join(directory, category.name);
            for (const entry of await readdir(categoryPath, { withFileTypes: true })) {
                if (!entry.isFile() || !entry.name.endsWith(".js") || entry.name.startsWith("_")) continue;
                const module = require(path.join(categoryPath, entry.name)) as { default: new () => Command };
                if (typeof module.default !== "function") continue;
                const command = new module.default() as Command;
                if (!(command instanceof Command)) continue;
                this.slash_commands.set(command.name, command);
            }
        }
    }
}
