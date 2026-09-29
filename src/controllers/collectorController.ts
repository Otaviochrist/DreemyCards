import { ButtonInteraction, SelectMenuInteraction, User, ComponentType, Message } from 'discord.js';
import type DreemyClient from "../client";
import { isUserBlacklisted } from "../security/authorization";

export class SelectMenuCollector {
    private interaction: Message; 
    private filter: (selectMenuInteraction: SelectMenuInteraction) => boolean;
    private options: any;
    private collectors: Map<string, any>;

    constructor(interaction: Message, private readonly client?: DreemyClient) {
        this.interaction = interaction;
        this.collectors = new Map();
    }

    public createCollector(userCommandID: string, callback: (user: User, selectMenuInteraction: any) => void, options?: any) {
        this.options = options || {};

        const collector = this.interaction.createMessageComponentCollector({
            time: this.options.time ?? 30000,
            componentType: ComponentType.StringSelect,
        });

        collector.on('collect', async (selectMenuInteraction) => {
            if(selectMenuInteraction.user.bot) return;
            if (selectMenuInteraction.user.id !== userCommandID) return;
            await selectMenuInteraction.deferUpdate();
            if (this.client && await isUserBlacklisted(this.client, selectMenuInteraction.user.id)) {
                await selectMenuInteraction.followUp({ content: "Você está impedido de utilizar este bot.", ephemeral: true });
                collector.stop();
                return;
            }

            if (!this.collectors.has(selectMenuInteraction.user.id)) {
                this.collectors.set(selectMenuInteraction.user.id, collector);
            }; 

            await callback(selectMenuInteraction.user, selectMenuInteraction);

            if (!this.options.multiple && this.collectors.has(selectMenuInteraction.user.id)) {
                this.collectors.get(selectMenuInteraction.user.id).stop();
                this.collectors.delete(selectMenuInteraction.user.id);
            };
        });

        collector.on('end', (collected) => {
            collected.forEach((i: SelectMenuInteraction) => {
                if (this.collectors.get(i.user.id)) {
                    this.collectors.delete(i.user.id);
                }
            });
        });
    }
}

export class ButtonCollector {
    private interaction: ButtonInteraction; 
    private filter: (buttonInteraction: ButtonInteraction) => boolean;
    private options: any;
    private collectors: Map<string, any>;
    constructor(interaction: ButtonInteraction, filter: (buttonInteraction: ButtonInteraction) => boolean, private readonly client?: DreemyClient) {
        this.interaction = interaction;
        this.filter = filter;
        this.collectors = new Map();
    };
    public createCollector(userCommandID: string, callback: (user: User, buttonInteraction: any) => void, options?: any) {
        this.options = options || {};
        const { onEnd, multiple, ...collectorOptions } = this.options;

        const collector = this.interaction.channel.createMessageComponentCollector({
            filter: this.filter,
            componentType: ComponentType.Button,
            time: 60_000,
            ...collectorOptions,
        });

        collector.on('collect', async (buttonInteraction) => {
            if(buttonInteraction.user.bot) return;
            if (buttonInteraction.user.id !== userCommandID) return;
            if (this.client && await isUserBlacklisted(this.client, buttonInteraction.user.id)) {
                await buttonInteraction.reply({ content: "Você está impedido de utilizar este bot.", ephemeral: true });
                collector.stop();
                return;
            }

            if (!this.collectors.has(buttonInteraction.user.id)) {  
                this.collectors.set(buttonInteraction.user.id, collector);
            };
            
            await buttonInteraction.deferUpdate();
            await callback(buttonInteraction.user, buttonInteraction);

            if (!multiple && this.collectors.has(buttonInteraction.user.id)) {
                this.collectors.get(buttonInteraction.user.id).stop();
                this.collectors.delete(buttonInteraction.user.id);
            };
        });

        collector.on('end', (collected, reason) => {
            collected.forEach((i) => {
                if (this.collectors.get(i.user.id)) {
                    this.collectors.delete(i.user.id);
                };
            });
            if (typeof onEnd === "function") {
                void Promise.resolve(onEnd(collected, reason)).catch((error: unknown) => {
                    console.error("[collector] falha no onEnd do ButtonCollector:", error);
                });
            }
        });
    };

    
};
