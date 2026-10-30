import { AttachmentBuilder, EmbedBuilder, StringSelectMenuOptionBuilder, type Client } from "discord.js";
import path from "node:path";
import { DAILY_PACKS, PAID_PACKS, RARITY_LABEL } from "../config/economy";
import type { Player } from "../types/player";
import { COLORS, brandFooter, formatMoney, sceneBody, sceneErrorEmbed } from "../ui/theme";
import { calculatePlayer, resolvePlayerPosition } from "./playersManager";

export { formatMoney };

export function moneyDots(value: number | bigint): string {
    const digits = value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `R$ ${digits}`;
}

export const PACK_RULE = "_**〣ㆍ—  ┈┈ ┈ ┈ ┈ ㆍ◜`⚽`◞ㆍ┈ ┈ ┈ ┈┈  —ㆍ〣**_";

export function packHubEmbed(saldo: bigint, client: Client): EmbedBuilder {
    const paid = Object.values(PAID_PACKS).map((pack) => `${pack.label} · ${pack.count} cartas ⎯ ${moneyDots(pack.price)}`);
    const daily = Object.values(DAILY_PACKS).map((pack) => {
        const availability = pack.requires ? `Vantagem ${pack.requires}` : "Grátis · a cada 24h";
        return `${pack.label} · ${pack.count} cartas ⎯ ${availability}`;
    });
    const packLines = [...paid, ...daily].map((line) => `> ╰┈➤ ${line}`);
    const description = [
        "> ﹒⊂⊃ **S**eu saldo:",
        "> \u200B",
        `> ╰┈➤ ${moneyDots(saldo)}`,
        "> \u200B",
        "> ﹒⊂⊃ **P**acks disponíveis:",
        "> \u200B",
        ...packLines,
    ].join("\n");

    return new EmbedBuilder()
        .setTitle("⌕﹕📘﹒﹒✧﹐Abertura ⎯ Pack ര")
        .setColor(COLORS.brand)
        .setDescription(description)
        .setImage("attachment://pack-hub-premium.png")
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
        .setTitle(`PACK ${opts.label.toUpperCase()}`)
        .setColor(opts.color)
        .setDescription("O lacre cede. As cartas saem uma a uma.")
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
    const sell = calculatePlayer(opts.player, "venda");
    const pos = resolvePlayerPosition(opts.player);
    const rarity = RARITY_LABEL[opts.player.raridade] ?? opts.player.raridade;
    const emoji = { gk: "🧤", zag: "🛡️", mc: "🎯", p: "⚡", ca: "⚽" }[opts.player.pos] ?? "⚽";
    const embed = new EmbedBuilder()
        .setAuthor({ name: `${opts.label} · ${opts.index}/${opts.total}` })
        .setTitle(`*ılıl﹑ㆍ❝${opts.player.nome} \`${emoji}\`﹒ ${opts.player.overall} OVRㆍ ❞ㆍ*`)
        .setColor(opts.color)
        .setDescription(
            [
                `> *╰┈➤ ・Estatísticas gerais: ${opts.player.habilidade} de habilidade · ${pos}*`,
                "> ㅤ",
                `> *╰┈➤ ・Repetida: ${opts.duplicate ? "Sim" : "Não"}*`,
                "> ㅤ",
                `> *╰┈➤ ・Raridade: ${rarity}*`,
                ...(opts.duplicate ? ["> ㅤ", `> *Repetida · vendida por **${sell.format}**.*`] : []),
            ].join("\n"),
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
    const lines = opts.players.map((player, index) => {
        total += calculatePlayer(player, "compra").value;
        const tag = opts.duplicates.has(player.id) ? "R" : "+";
        return `${index + 1}. ${player.nome}  ·  ${player.overall}  ·  ${RARITY_LABEL[player.raridade] ?? player.raridade}  \`${tag}\``;
    });
    const best = opts.players.reduce((prev, current) => (Number(prev.overall) >= Number(current.overall) ? prev : current));
    const embed = new EmbedBuilder()
        .setTitle(`PACK ${opts.label.toUpperCase()}`)
        .setColor(opts.color)
        .setDescription(sceneBody(`${opts.players.length} cartas · \`+\` nova · \`R\` repetida.`, [formatMoney(total), ...lines]))
        .setFooter(brandFooter(opts.client, "Packs"));
    if (best?.foto_card) embed.setImage(best.foto_card);
    return embed;
}

export function packFailEmbed(cause: string, command = "/pack"): EmbedBuilder {
    return sceneErrorEmbed({ title: "Pack bloqueado", cause, command });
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
