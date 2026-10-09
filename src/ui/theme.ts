import {
    Client,
    EmbedBuilder,
    MessageFlags,
    type EmbedFooterOptions,
    type InteractionReplyOptions,
    type RepliableInteraction,
} from "discord.js";
import type { Raridade } from "../types/player";

export const BRAND = "DreemyCards";

export const COLORS = {
    brand: 0x6c5ce7,
    neutral: 0x1c1c1c,
    money: 0x1f8f5f,
    success: 0x2ecc71,
    warning: 0xf39c12,
    danger: 0xe74c3c,
    win: 0xc4a35a,
    draw: 0x8b9199,
    sceneError: 0xb03a2e,
} as const;

/** Uma frase + bloco de números (cena / carta / ficha). */
export function sceneBody(sentence: string, lines: string[]): string {
    const block = lines.filter(Boolean).join("\n");
    return block ? `${sentence}\n\n${block}` : sentence;
}

export function sceneErrorEmbed(opts: { title: string; cause: string; command: string }): EmbedBuilder {
    return new EmbedBuilder()
        .setColor(COLORS.sceneError)
        .setTitle(opts.title)
        .setDescription(`${opts.cause}\n\ncomando: \`${opts.command}\``);
}

export const RARITY_COLORS: Record<Raridade, number> = {
    bronze: 0xb87333,
    prata: 0xa8b0b8,
    ouro: 0xc4a35a,
    especial: 0x6c5ce7,
    secreto: 0xe84393,
};

/**
 * Emojis de aplicação (Developer Portal > Emojis) funcionam em qualquer servidor.
 * Defina `EMOJI_DENY`, `EMOJI_OK` e `EMOJI_ARROW` como `<:nome:id>`; sem isso usa Unicode.
 */
export const EMOJI = {
    deny: process.env.EMOJI_DENY || "❌",
    ok: process.env.EMOJI_OK || "✅",
    arrow: process.env.EMOJI_ARROW || "›",
} as const;

export const MESSAGES = {
    notRegistered: "Você precisa criar um time com `/registrar`.",
    targetNotRegistered: "Este usuário ainda não tem um time registrado.",
    blacklisted: "Você está impedido de usar este bot.",
    notYourButton: "Este botão não é para você.",
    generic: "Não foi possível concluir a ação agora. Tente novamente mais tarde.",
} as const;

export function brandFooter(client?: Client | null, suffix?: string): EmbedFooterOptions {
    return {
        text: suffix ? `${BRAND} · ${suffix}` : BRAND,
        iconURL: client?.user?.displayAvatarURL({ size: 128, extension: "png" }),
    };
}

export function formatMoney(value: number | bigint): string {
    return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
}

export const denyText = (message: string) => `${EMOJI.deny} **${message}**`;
export const okText = (message: string) => `${EMOJI.ok} **${message}**`;

/**
 * Responde de forma privada com o texto dado, respeitando o estado da interação:
 * se já foi adiada, edita a resposta pendente; se já respondeu, envia um followUp.
 */
async function respond(interaction: RepliableInteraction, content: string): Promise<unknown> {
    const payload: InteractionReplyOptions = { content, embeds: [], components: [], flags: MessageFlags.Ephemeral };
    if (interaction.deferred && !interaction.replied) {
        return interaction.editReply({ content, embeds: [], components: [], files: [] });
    }
    if (interaction.replied) return interaction.followUp(payload);
    return interaction.reply(payload);
}

export function replyError(interaction: RepliableInteraction, message: string): Promise<unknown> {
    return respond(interaction, denyText(message));
}

export async function replySceneError(
    interaction: RepliableInteraction,
    opts: { title: string; cause: string; command: string },
): Promise<unknown> {
    const embed = sceneErrorEmbed(opts);
    const payload: InteractionReplyOptions = { content: "", embeds: [embed], components: [], flags: MessageFlags.Ephemeral };
    if (interaction.deferred && !interaction.replied) {
        return interaction.editReply({ content: "", embeds: [embed], components: [], files: [] });
    }
    if (interaction.replied) return interaction.followUp(payload);
    return interaction.reply(payload);
}

export function replySuccess(interaction: RepliableInteraction, message: string): Promise<unknown> {
    return respond(interaction, okText(message));
}
