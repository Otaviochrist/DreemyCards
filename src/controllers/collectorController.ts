import {
    ButtonInteraction,
    Collection,
    ComponentType,
    Message,
    MessageFlags,
    StringSelectMenuInteraction,
    UserSelectMenuInteraction,
} from "discord.js";
import type DreemyClient from "../client";
import { isUserBlacklisted } from "../security/authorization";
import { MESSAGES, denyText } from "../ui/theme";

type ComponentInteraction = ButtonInteraction | StringSelectMenuInteraction | UserSelectMenuInteraction;

export type CollectorHandle = { stop: (reason?: string) => void };

type CollectOptions<T extends ComponentInteraction> = {
    client: DreemyClient;
    message: Message;
    /** Quem pode usar os componentes. Outros usuários recebem um aviso privado. */
    allowedUserIds: string[];
    /** Se definido, ignora componentes com outros customIds. */
    customIds?: string[];
    time?: number;
    /** Continua coletando depois da primeira interação. */
    multiple?: boolean;
    /** Se true, não chama deferUpdate (ex.: abrir modal). */
    skipDefer?: boolean;
    onCollect: (interaction: T, handle: CollectorHandle) => Promise<unknown>;
    onEnd?: (collected: Collection<string, T>, reason: string) => Promise<unknown> | unknown;
};

function collect<T extends ComponentInteraction>(
    componentType: ComponentType.Button | ComponentType.StringSelect | ComponentType.UserSelect,
    options: CollectOptions<T>,
): CollectorHandle {
    const collector = options.message.createMessageComponentCollector({
        componentType,
        time: options.time ?? 60_000,
        filter: (interaction) => !options.customIds || options.customIds.includes(interaction.customId),
    });
    const handle: CollectorHandle = { stop: (reason) => collector.stop(reason) };
    let busy = false;

    collector.on("collect", async (raw) => {
        const interaction = raw as T;
        if (!options.allowedUserIds.includes(interaction.user.id)) {
            await interaction.reply({ content: denyText(MESSAGES.notYourButton), flags: MessageFlags.Ephemeral });
            return;
        }
        try {
            if (await isUserBlacklisted(options.client, interaction.user.id)) {
                await interaction.reply({ content: denyText(MESSAGES.blacklisted), flags: MessageFlags.Ephemeral });
                collector.stop("blacklisted");
                return;
            }
            // Evita processar dois cliques simultâneos (duplo clique no mesmo botão).
            if (busy) {
                if (!options.skipDefer) await interaction.deferUpdate();
                return;
            }
            busy = true;
            if (!options.skipDefer) await interaction.deferUpdate();
            if (!options.multiple) collector.stop("collected");
            await options.onCollect(interaction, handle);
        } catch {
            console.error("[collector] falha ao processar componente");
            try {
                const payload = { content: denyText(MESSAGES.generic), flags: MessageFlags.Ephemeral } as const;
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch {
                // A interação pode ter expirado; o erro original já foi registrado.
            }
        } finally {
            busy = false;
        }
    });

    collector.on("end", (collected, reason) => {
        if (!options.onEnd) return;
        void Promise.resolve(options.onEnd(collected as Collection<string, T>, reason)).catch(() => {
            console.error("[collector] falha no onEnd");
        });
    });

    return handle;
}

export function collectButtons(options: CollectOptions<ButtonInteraction>): CollectorHandle {
    return collect(ComponentType.Button, options);
}

export function collectSelect(options: CollectOptions<StringSelectMenuInteraction>): CollectorHandle {
    return collect(ComponentType.StringSelect, options);
}

export function collectUserSelect(options: CollectOptions<UserSelectMenuInteraction>): CollectorHandle {
    return collect(ComponentType.UserSelect, options);
}
