import { CommandInteraction, StringSelectMenuBuilder, ActionRowBuilder, StringSelectMenuOptionBuilder, User, SelectMenuInteraction } from 'discord.js';
import { calculateRaridades, definePrice, generatePlayers, calculatePlayer } from '../../controllers/playersManager';
import { SelectMenuCollector } from '../../controllers/collectorController';
import Command from '../../controllers/commandStructure';
import DreemyClient from '../../client';
import { randomUUID } from 'crypto';
import { addPackPlayer, chargePackAndAwardPlayers, claimCooldown } from '../../controllers/economyManager';
import {
    PACK_TIER_COLOR,
    formatCooldown,
    formatMoney,
    packCardEmbed,
    packHubEmbed,
    packImage,
    packOpeningEmbed,
    packSummaryEmbed,
} from '../../controllers/packUi';

const DAY_MS = 24 * 60 * 60 * 1000;

export default class extends Command {
    constructor() { super('pack', 'Pegue seus packs diarios ou compre-os.', ['SendMessages']); }
    buildCommand() { this.builder.setDMPermission(false); }
    getTimeRemaining(lastCommandUsage: number, cooldownTime: number): number {
        return cooldownTime - (Date.now() - lastCommandUsage);
    }

    async revealCards(
        interaction: CommandInteraction,
        findUser: { elenco: string[] },
        players: any[],
        label: string,
        color: number,
        footerIcon: string | undefined,
        onCard?: (player: any, duplicate: boolean) => Promise<void>,
    ) {
        const owned = findUser.elenco;
        const delay = 5000;
        for (const [index, player] of players.entries()) {
            await new Promise((resolve) => setTimeout(resolve, delay));
            const duplicate = owned.includes(player.id);
            if (onCard) await onCard(player, duplicate);
            const embed = packCardEmbed({
                label,
                color,
                player,
                index: index + 1,
                total: players.length,
                duplicate,
                footerIcon,
            });
            await interaction.editReply({ content: "", embeds: [embed], components: [], attachments: [] });
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
        const summary = packSummaryEmbed({
            label,
            color,
            players,
            ownedIds: owned,
            footerIcon,
        });
        await interaction.editReply({ embeds: [summary], attachments: [] });
    }

    async handleExecution(client: DreemyClient, interaction: CommandInteraction) {
        await interaction.deferReply();
        const findUser = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } });
        if (!findUser) {
            return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**` });
        }

        const footerIcon = client.user?.displayAvatarURL({ size: 128, extension: "png" });
        const hub = packHubEmbed(findUser.money, footerIcon);
        const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(randomUUID())
                .setPlaceholder('Escolhe o pack')
                .addOptions(
                    new StringSelectMenuOptionBuilder().setLabel('Bronze').setDescription('3 cartas  ·  15 milhões').setValue('pack_bronze'),
                    new StringSelectMenuOptionBuilder().setLabel('Prata').setDescription('3 cartas  ·  30 milhões').setValue('pack_raro'),
                    new StringSelectMenuOptionBuilder().setLabel('Ouro').setDescription('4 cartas  ·  50 milhões').setValue('pack_epico'),
                    new StringSelectMenuOptionBuilder().setLabel('Lendário').setDescription('5 cartas  ·  75 milhões').setValue('pack_lendario'),
                    new StringSelectMenuOptionBuilder().setLabel('Diário').setDescription('3 cartas  ·  grátis a cada 24h').setValue('pack_daily_common'),
                    new StringSelectMenuOptionBuilder().setLabel('Assinante').setDescription('3 cartas  ·  vantagem').setValue('pack_daily_assinante'),
                    new StringSelectMenuOptionBuilder().setLabel('Booster').setDescription('3 cartas  ·  vantagem').setValue('pack_daily_booster'),
                ),
        );

        const message = await interaction.editReply({ embeds: [hub], components: [row] });
        const selectMenuCollector = new SelectMenuCollector(message, client);

        const denyMoney = (price: number) => {
            const diff = price - findUser.money;
            return interaction.editReply({
                content: `<:Negado:1023390188782751836> | **Saldo insuficiente.** Falta ${formatMoney(diff)}.`,
                components: [],
                embeds: [],
            });
        };

        const startPaid = async (opts: {
            priceKey: string;
            label: string;
            color: number;
            count: number;
            imageFile: string;
        }) => {
            const price = await definePrice(opts.priceKey);
            if (findUser.money < price) return denyMoney(price);
            const raridades = await calculateRaridades(opts.priceKey);
            const players = await generatePlayers(raridades, client, opts.count);
            if (!await chargePackAndAwardPlayers(client, interaction.user.id, price, players.map((player) => ({
                id: player.id,
                resaleValue: calculatePlayer(player, "venda").value,
            })))) {
                return interaction.editReply({
                    content: `<:Negado:1023390188782751836> | **Saldo insuficiente.**`,
                    components: [],
                    embeds: [],
                });
            }
            const file = packImage(opts.imageFile);
            await interaction.editReply({
                content: "",
                components: [],
                embeds: [packOpeningEmbed({ label: opts.label, color: opts.color, imageName: opts.imageFile, footerIcon })],
                files: [file],
            });
            await this.revealCards(interaction, findUser, players, opts.label, opts.color, footerIcon);
        };

        const startDaily = async (opts: {
            cooldownField: "dailyCommonCooldown" | "dailyAssinanteCooldown" | "dailyBoosterCooldown";
            lastUsed: bigint;
            gate?: () => string | null;
            priceKey: string;
            label: string;
            color: number;
            imageFile: string;
        }) => {
            const blocked = opts.gate?.();
            if (blocked) {
                return interaction.editReply({ content: `<:Negado:1023390188782751836> | **${blocked}**`, components: [], embeds: [] });
            }
            if (!await claimCooldown(client, interaction.user.id, opts.cooldownField, DAY_MS)) {
                const remaining = this.getTimeRemaining(Number(opts.lastUsed), DAY_MS);
                return interaction.editReply({
                    content: `<:Negado:1023390188782751836> | **Disponível em ${formatCooldown(remaining)}.**`,
                    components: [],
                    embeds: [],
                });
            }
            const raridades = await calculateRaridades(opts.priceKey);
            const players = await generatePlayers(raridades, client, 3);
            const file = packImage(opts.imageFile);
            await interaction.editReply({
                content: "",
                components: [],
                embeds: [packOpeningEmbed({ label: opts.label, color: opts.color, imageName: opts.imageFile, footerIcon })],
                files: [file],
            });
            await this.revealCards(interaction, findUser, players, opts.label, opts.color, footerIcon, async (player, duplicate) => {
                const sell = calculatePlayer(player, "venda").value;
                await addPackPlayer(client, interaction.user.id, player.id, duplicate ? sell : 0);
            });
        };

        selectMenuCollector.createCollector(interaction.user.id, async (_user: User, select: SelectMenuInteraction) => {
            const choice = select.values[0];
            const vantages = findUser.vantages as Record<string, unknown>;

            if (choice === 'pack_bronze') {
                return startPaid({ priceKey: "bronze", label: "Bronze", color: PACK_TIER_COLOR.bronze, count: 3, imageFile: "bronze-pack.png" });
            }
            if (choice === 'pack_raro') {
                return startPaid({ priceKey: "raro", label: "Prata", color: PACK_TIER_COLOR.prata, count: 3, imageFile: "silver-pack.png" });
            }
            if (choice === 'pack_epico') {
                return startPaid({ priceKey: "épico", label: "Ouro", color: PACK_TIER_COLOR.ouro, count: 4, imageFile: "gold-pack.png" });
            }
            if (choice === 'pack_lendario') {
                return startPaid({ priceKey: "lendário", label: "Lendário", color: PACK_TIER_COLOR.lendario, count: 5, imageFile: "legendary-pack.png" });
            }
            if (choice === 'pack_daily_common') {
                return startDaily({
                    cooldownField: "dailyCommonCooldown",
                    lastUsed: findUser.dailyCommonCooldown,
                    priceKey: "bronze",
                    label: "Diário",
                    color: PACK_TIER_COLOR.bronze,
                    imageFile: "bronze-pack.png",
                });
            }
            if (choice === 'pack_daily_assinante') {
                return startDaily({
                    cooldownField: "dailyAssinanteCooldown",
                    lastUsed: findUser.dailyAssinanteCooldown,
                    gate: () => (vantages.premium === false ? "Precisas da vantagem assinante." : null),
                    priceKey: "raro",
                    label: "Assinante",
                    color: PACK_TIER_COLOR.prata,
                    imageFile: "silver-pack.png",
                });
            }
            if (choice === 'pack_daily_booster') {
                return startDaily({
                    cooldownField: "dailyBoosterCooldown",
                    lastUsed: findUser.dailyBoosterCooldown,
                    gate: () => (vantages.booster === false ? "Precisas da vantagem booster." : null),
                    priceKey: "bronze",
                    label: "Booster",
                    color: PACK_TIER_COLOR.bronze,
                    imageFile: "bronze-pack.png",
                });
            }
        });
    }
}
