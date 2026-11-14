import { ComponentType, Message, MessageFlags, type MappedInteractionTypes, type ReadonlyCollection } from "discord.js";
import type DreemyClient from "../client";
import { isUserBlacklisted } from "../security/authorization";
import { MESSAGES, denyText } from "../ui/theme";

type CollectType = ComponentType.Button | ComponentType.StringSelect | ComponentType.UserSelect;

export type CollectorHandle = { stop: (reason?: string) => void };

type CollectOptions<K extends CollectType> = {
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
    onCollect: (interaction: MappedInteractionTypes[K], handle: CollectorHandle) => Promise<unknown>;
    onEnd?: (collected: ReadonlyCollection<string, MappedInteractionTypes[K]>, reason: string) => Promise<unknown> | unknown;
};

function collect<K extends CollectType>(componentType: K, options: CollectOptions<K>): CollectorHandle {
    const collector = options.message.createMessageComponentCollector({
        componentType,
        time: options.time ?? 60_000,
        filter: (interaction) => !options.customIds || options.customIds.includes(interaction.customId),
    });
    const handle: CollectorHandle = { stop: (reason) => collector.stop(reason) };
    let busy = false;

    const context = (interaction: MappedInteractionTypes[K]) => ({
        customId: interaction.customId,
        userId: interaction.user.id,
        messageId: options.message.id,
        channelId: options.message.channelId,
    });

    collector.on("collect", async (interaction) => {
        if (!options.allowedUserIds.includes(interaction.user.id)) {
            await interaction
                .reply({ content: denyText(MESSAGES.notYourButton), flags: MessageFlags.Ephemeral })
                .catch((error: unknown) =>
                    console.error("[collector] falha ao avisar usuário não autorizado:", context(interaction), error),
                );
            return;
        }
        let acquired = false;
        try {
            if (!options.skipDefer && !interaction.deferred && !interaction.replied) await interaction.deferUpdate();
            if (await isUserBlacklisted(options.client, interaction.user.id)) {
                const payload = { content: denyText(MESSAGES.blacklisted), flags: MessageFlags.Ephemeral } as const;
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
                collector.stop("blacklisted");
                return;
            }
            // Evita processar dois cliques simultâneos (duplo clique no mesmo botão).
            if (busy) return;
            busy = true;
            acquired = true;
            if (!options.multiple) collector.stop("collected");
            await options.onCollect(interaction, handle);
        } catch (error) {
            console.error("[collector] falha ao processar componente:", context(interaction), error);
            try {
                // Após deferUpdate a mensagem original é o painel público; o aviso vai por followUp efêmero.
                const payload = { content: denyText(MESSAGES.generic), flags: MessageFlags.Ephemeral } as const;
                if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
                else await interaction.reply(payload);
            } catch (replyFailure) {
                // A interação pode ter expirado; o erro original já foi registrado acima.
                console.error("[collector] falha ao enviar aviso de erro:", context(interaction), replyFailure);
            }
        } finally {
            if (acquired) busy = false;
        }
    });

    collector.on("end", (collected, reason) => {
        if (!options.onEnd) return;
        void Promise.resolve(options.onEnd(collected, reason)).catch((error: unknown) => {
            console.error(
                "[collector] falha no onEnd:",
                { reason, messageId: options.message.id, channelId: options.message.channelId },
                error,
            );
        });
    });

    return handle;
}

export function collectButtons(options: CollectOptions<ComponentType.Button>): CollectorHandle {
    return collect(ComponentType.Button, options);
}

export function collectSelect(options: CollectOptions<ComponentType.StringSelect>): CollectorHandle {
    return collect(ComponentType.StringSelect, options);
}

export function collectUserSelect(options: CollectOptions<ComponentType.UserSelect>): CollectorHandle {
    return collect(ComponentType.UserSelect, options);
}
