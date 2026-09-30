import { AttachmentBuilder, EmbedBuilder, StringSelectMenuOptionBuilder, type Client } from "discord.js";
import path from "node:path";
import { DAILY_PACKS, PAID_PACKS, RARITY_LABEL } from "../config/economy";
import type { Player } from "../types/player";
import { COLORS, brandFooter, formatMoney } from "../ui/theme";
import { calculatePlayer, resolvePlayerPosition } from "./playersManager";

export { formatMoney };

function box(lines: string[]) {
    return `\`\`\`\n${lines.join("\n")}\n\`\`\``;
}

function row(name: string, mid: string, right: string) {
    return `${name.padEnd(10)}${mid.padStart(14)}    ${right}`;
}

const shortMoney = (value: number) => value.toLocaleString("pt-BR");

export function packHubEmbed(saldo: bigint, client: Client): EmbedBuilder {
    const paid = box(Object.values(PAID_PACKS).map((pack) => row(pack.label, shortMoney(pack.price), `${pack.count} cartas`)));
    const free = box(Object.values(DAILY_PACKS).map((pack) => row(pack.label, pack.requires ? "vantagem" : "24h", `${pack.count} cartas`)));
    return new EmbedBuilder()
        .setAuthor({ name: "Packs", iconURL: client.user?.displayAvatarURL({ size: 128 }) })
        .setTitle(formatMoney(saldo))
        .setColor(COLORS.neutral)
        .setDescription(`Seu saldo\n**Loja**${paid}**Grátis**${free}Cartas repetidas são vendidas automaticamente.`)
        .setFooter(brandFooter(client, "Packs"));
}

export function packMenuOptions(): StringSelectMenuOptionBuilder[] {
    return [
        ...Object.entries(PAID_PACKS).map(([id, pack]) =>
            new StringSelectMenuOptionBuilder()
                .setLabel(pack.label)
                .setDescription(`${pack.count} cartas · ${formatMoney(pack.price)}`)
                .setValue(`paid:${id}`),
        ),
        ...Object.entries(DAILY_PACKS).map(([id, pack]) =>
            new StringSelectMenuOptionBuilder()
                .setLabel(pack.label)
                .setDescription(`${pack.count} cartas · ${pack.hint}`)
                .setValue(`daily:${id}`),
        ),
    ];
}

export function packOpeningEmbed(opts: { label: string; color: number; imageName: string; client: Client }): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(`Pack ${opts.label}`)
        .setColor(opts.color)
        .setDescription("Abrindo...")
        .setImage(`attachment://${opts.imageName}`)
        .setFooter(brandFooter(opts.client, "Packs"));
}

export function packCardEmbed(opts: {
    label: string;
    color: number;
    player: Player;
    index: number;
    total: number;
    duplicate: boolean;
    client: Client;
}): EmbedBuilder {
    const buy = calculatePlayer(opts.player, "compra");
    const sell = calculatePlayer(opts.player, "venda");
    const pos = resolvePlayerPosition(opts.player);
    const rarity = RARITY_LABEL[opts.player.raridade] ?? opts.player.raridade;
    const embed = new EmbedBuilder()
        .setAuthor({ name: `${opts.label} · ${opts.index}/${opts.total}` })
        .setTitle(opts.player.nome)
        .setColor(opts.color)
        .setDescription(
            opts.duplicate
                ? `Repetida · vendida por **${sell.format}**\n${rarity} · ${opts.player.overall}\n${pos}`
                : `${rarity} · ${opts.player.overall}\n${pos}\n**${buy.format}**`,
        )
        .setFooter(brandFooter(opts.client, "Packs"));
    if (opts.player.foto_card) embed.setImage(opts.player.foto_card);
    return embed;
}

export function packSummaryEmbed(opts: {
    label: string;
    color: number;
    players: Player[];
    duplicates: ReadonlySet<string>;
    client: Client;
}): EmbedBuilder {
    let total = 0;
    const lines = opts.players.map((player) => {
        total += calculatePlayer(player, "compra").value;
        const tag = opts.duplicates.has(player.id) ? "R" : "+";
        return `${tag}  ${player.nome}  ${player.overall}  ${RARITY_LABEL[player.raridade] ?? player.raridade}`;
    });
    const best = opts.players.reduce((prev, current) => (Number(prev.overall) >= Number(current.overall) ? prev : current));
    const embed = new EmbedBuilder()
        .setTitle(`Pack ${opts.label} · ${formatMoney(total)}`)
        .setColor(opts.color)
        .setDescription(`${opts.players.length} cartas · \`+\` nova · \`R\` repetida (vendida)\n${box(lines)}`)
        .setFooter(brandFooter(opts.client, "Packs"));
    if (best?.foto_card) embed.setImage(best.foto_card);
    return embed;
}

export function packImage(fileName: string): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", fileName), { name: fileName });
}

export function formatCooldown(remainingMs: number): string {
    const hours = Math.floor(remainingMs / 3600000);
    const minutes = Math.floor((remainingMs % 3600000) / 60000);
    if (hours > 0) return `${hours}h ${minutes}min`;
    if (minutes > 0) return `${minutes}min`;
    return `${Math.max(1, Math.floor(remainingMs / 1000))}s`;
}
