import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChatInputCommandInteraction, StringSelectMenuBuilder } from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import {
    DAILY_COOLDOWN_MS,
    DAILY_PACKS,
    PACK_REVEAL_DELAY_MS,
    PAID_PACKS,
    type CooldownField,
    type DailyPackId,
    type PackDefinition,
    type PaidPackId,
} from "../../config/economy";
import { collectButtons, collectSelect } from "../../controllers/collectorController";
import { awardCards, claimCooldown, refundCooldown } from "../../controllers/economyManager";
import { calculatePlayer, generatePlayers } from "../../controllers/playersManager";
import {
    formatCooldown,
    packCardEmbed,
    packFailEmbed,
    packHubEmbed,
    packImage,
    packMenuOptions,
    packOpeningEmbed,
    packSummaryEmbed,
} from "../../controllers/packUi";
import type { Player } from "../../types/player";
import { MESSAGES, formatMoney, replyError } from "../../ui/theme";

/** Espera `ms` ou até o sinal de pular ser disparado. */
function waitOrSkip(ms: number, skip: { skipped: boolean; wake?: () => void }): Promise<void> {
    if (skip.skipped) return Promise.resolve();
    return new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        skip.wake = () => {
            clearTimeout(timer);
            resolve();
        };
    });
}

export default class extends Command {
    constructor() {
        super("pack", "Abra seus packs diários ou compre packs na loja.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly();
    }

    async reveal(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction,
        pack: PackDefinition,
        players: Player[],
        duplicates: ReadonlySet<string>,
    ) {
        const skipId = randomUUID();
        const skipRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(skipId).setLabel("Pular").setStyle(ButtonStyle.Secondary),
        );
        const message = await interaction.editReply({
            content: "",
            embeds: [packOpeningEmbed({ label: pack.label, color: pack.color, imageName: pack.image, client })],
            components: [skipRow],
            files: [packImage(pack.image)],
        });

        const skip: { skipped: boolean; wake?: () => void } = { skipped: false };
        const collector = collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [skipId],
            time: PACK_REVEAL_DELAY_MS * (players.length + 2),
            onCollect: async () => {
                skip.skipped = true;
                skip.wake?.();
            },
        });

        for (const [index, player] of players.entries()) {
            await waitOrSkip(PACK_REVEAL_DELAY_MS, skip);
            if (skip.skipped) break;
            await interaction.editReply({
                embeds: [
                    packCardEmbed({
                        label: pack.label,
                        color: pack.color,
                        player,
                        index: index + 1,
                        total: players.length,
                        duplicate: duplicates.has(player.id),
                        client,
                    }),
                ],
                components: [skipRow],
                attachments: [],
            });
        }
        if (!skip.skipped) await waitOrSkip(PACK_REVEAL_DELAY_MS, skip);
        collector.stop("done");
        await interaction.editReply({
            embeds: [packSummaryEmbed({ label: pack.label, color: pack.color, players, duplicates, client })],
            components: [],
            attachments: [],
        });
    }

    async openPaid(client: DreemyClient, interaction: ChatInputCommandInteraction, id: PaidPackId) {
        const pack = PAID_PACKS[id];
        const players = generatePlayers(client.catalog, pack.chances, pack.count);
        const result = await awardCards(
            client,
            interaction.user.id,
            players.map((player) => ({ id: player.id, resaleValue: calculatePlayer(player, "venda").value })),
            pack.price,
        );
        if (!result) {
            return interaction.editReply({
                content: "",
                embeds: [
                    packFailEmbed(`Saldo insuficiente. O pack ${pack.label} custa ${formatMoney(pack.price)}.`),
                ],
                components: [],
                files: [],
            });
        }
        return this.reveal(client, interaction, pack, players, result.duplicates);
    }

    async openDaily(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction,
        id: DailyPackId,
        user: { vantages: unknown } & Record<CooldownField, bigint>,
    ) {
        const pack = DAILY_PACKS[id];
        const vantages = (user.vantages ?? {}) as Record<string, unknown>;
        if (pack.requires && vantages[pack.requires] !== true) {
            const label = pack.requires === "premium" ? "assinante" : "booster";
            return interaction.editReply({
                content: "",
                embeds: [packFailEmbed(`Você precisa da vantagem ${label} para abrir este pack.`)],
                components: [],
                files: [],
            });
        }

        const players = generatePlayers(client.catalog, pack.chances, pack.count);
        if (!(await claimCooldown(client, interaction.user.id, pack.cooldownField, DAILY_COOLDOWN_MS))) {
            const remaining = Number(user[pack.cooldownField]) - Date.now();
            return interaction.editReply({
                content: "",
                embeds: [packFailEmbed(`Pack ${pack.label} disponível em ${formatCooldown(remaining)}.`)],
                components: [],
                files: [],
            });
        }
        const result = await awardCards(
            client,
            interaction.user.id,
            players.map((player) => ({ id: player.id, resaleValue: calculatePlayer(player, "venda").value })),
        );
        if (!result) {
            await refundCooldown(client, interaction.user.id, pack.cooldownField);
            return interaction.editReply({ content: "", embeds: [packFailEmbed(MESSAGES.generic)], components: [], files: [] });
        }
        return this.reveal(client, interaction, pack, players, result.duplicates);
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const user = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
        if (!user) return replyError(interaction, MESSAGES.notRegistered);
        await interaction.deferReply();

        const menu = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder().setCustomId(randomUUID()).setPlaceholder("Escolher pack...").addOptions(packMenuOptions()),
        );
        const message = await interaction.editReply({
            embeds: [packHubEmbed(user.money, client)],
            components: [menu],
            files: [packImage("pack-hub-banner.jpg")],
        });

        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            time: 60_000,
            onCollect: async (select) => {
                const [kind, id] = select.values[0].split(":");
                if (kind === "paid" && id in PAID_PACKS) return this.openPaid(client, interaction, id as PaidPackId);
                if (kind === "daily" && id in DAILY_PACKS) return this.openDaily(client, interaction, id as DailyPackId, user);
            },
            onEnd: async (_collected, reason) => {
                if (reason === "time") await interaction.editReply({ components: [] });
            },
        });
    }
}
