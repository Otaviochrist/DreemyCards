import { AttachmentBuilder, EmbedBuilder } from "discord.js";
import path from "node:path";
import { calculatePlayer, resolvePlayerPosition } from "./playersManager";

export const PACK_HUB_COLOR = 0x6c5ce7;
export const PACK_TIER_COLOR = {
    bronze: 0xb87333,
    prata: 0xa8b0b8,
    ouro: 0xc4a35a,
    lendario: 0x6c5ce7,
} as const;

export const formatMoney = (value: number) =>
    value.toLocaleString("pt-BR", { style: "currency", currency: "EUR" });

export function packFooter(iconURL?: string) {
    return { text: "DreemyCards", iconURL };
}

export function packHubEmbed(saldo: number, footerIcon?: string): EmbedBuilder {
    const paid = [
        "\u001b[31mBronze      15.000.000    3 cartas\u001b[0m",
        "\u001b[37mPrata       30.000.000    3 cartas\u001b[0m",
        "\u001b[33mOuro        50.000.000    4 cartas\u001b[0m",
        "\u001b[35mLendário    75.000.000    5 cartas\u001b[0m",
    ].join("\n");
    const free = [
        "\u001b[32mDiário       24h          3 cartas\u001b[0m",
        "\u001b[36mAssinante    vantagem     3 cartas\u001b[0m",
        "\u001b[34mBooster      vantagem     3 cartas\u001b[0m",
    ].join("\n");
    return new EmbedBuilder()
        .setAuthor({ name: "DreemyCards", iconURL: footerIcon })
        .setTitle(formatMoney(saldo))
        .setColor(PACK_HUB_COLOR)
        .setDescription(
            `saldo\n\`\`\`ansi\n${paid}\n\`\`\`\n\`\`\`ansi\n${free}\n\`\`\`\nRepetidas são vendidas na abertura.`,
        )
        .setFooter(packFooter(footerIcon));
}

export function packOpeningEmbed(opts: {
    label: string;
    color: number;
    imageName: string;
    footerIcon?: string;
}): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(opts.label)
        .setColor(opts.color)
        .setDescription("A abrir")
        .setImage(`attachment://${opts.imageName}`)
        .setFooter(packFooter(opts.footerIcon));
}

export function packCardEmbed(opts: {
    label: string;
    color: number;
    player: any;
    index: number;
    total: number;
    duplicate: boolean;
    footerIcon?: string;
}): EmbedBuilder {
    const buy = calculatePlayer(opts.player, "compra");
    const sell = calculatePlayer(opts.player, "venda");
    const pos = resolvePlayerPosition(opts.player);
    const embed = new EmbedBuilder()
        .setAuthor({ name: `${opts.label}  ${opts.index}/${opts.total}` })
        .setTitle(opts.player.nome)
        .setColor(opts.color)
        .setDescription(
            opts.duplicate
                ? `Repetida  vendida por **${sell.format}**\n${opts.player.raridade}  ${opts.player.overall}\n${pos}`
                : `${opts.player.raridade}  ${opts.player.overall}\n${pos}\n**${buy.format}**`,
        )
        .setFooter(packFooter(opts.footerIcon));
    if (opts.player.foto_card) embed.setImage(opts.player.foto_card);
    return embed;
}

export function packSummaryEmbed(opts: {
    label: string;
    color: number;
    players: any[];
    ownedIds: string[];
    footerIcon?: string;
}): EmbedBuilder {
    let total = 0;
    const lines = opts.players.map((player) => {
        const priced = calculatePlayer(player, "compra");
        total += priced.value;
        const duplicate = opts.ownedIds.includes(player.id);
        const tag = duplicate ? "R" : "+";
        const color = duplicate ? "33" : "32";
        return `\u001b[${color}m${tag}  ${player.nome}  ${player.overall}  ${player.raridade}\u001b[0m`;
    });
    const best = opts.players.reduce((prev, current) =>
        prev.overall > current.overall ? prev : current,
    );
    const embed = new EmbedBuilder()
        .setTitle(formatMoney(total))
        .setColor(opts.color)
        .setDescription(`**${opts.label}**  ${opts.players.length} cartas\n\`\`\`ansi\n${lines.join("\n")}\n\`\`\``)
        .setFooter(packFooter(opts.footerIcon));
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
