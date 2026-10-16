import { AttachmentBuilder, type EmbedBuilder } from "discord.js";
import path from "node:path";

export type RpBannerKind =
    | "carrinho"
    | "passe"
    | "goleiro"
    | "chute"
    | "drible"
    | "cabeceio"
    | "bloqueio"
    | "desarme"
    | "lateral"
    | "correr"
    | "saidaGoleiro"
    | "dominio";

export const RP_ACTION_BANNERS: Record<RpBannerKind, { file: string; color: number }> = {
    carrinho: { file: "carrinho.png", color: 0x842823 },
    passe: { file: "passe.png", color: 0x3c7ea9 },
    goleiro: { file: "goleiro.png", color: 0x248047 },
    chute: { file: "chute.png", color: 0x302d53 },
    drible: { file: "drible.png", color: 0x334479 },
    cabeceio: { file: "cabeceio.png", color: 0x25502d },
    bloqueio: { file: "bloqueio.png", color: 0x255685 },
    desarme: { file: "desarme.png", color: 0xb09c26 },
    lateral: { file: "lateral.png", color: 0x83423e },
    correr: { file: "correr.png", color: 0x9a9a95 },
    saidaGoleiro: { file: "sair-do-gol.png", color: 0x3a5922 },
    dominio: { file: "dominio.png", color: 0x7b211e },
};

/** Lê apenas o título emitido por formatRpAction, nunca a descrição do lance adversário. */
export function rpBannerForText(text: string): RpBannerKind | undefined {
    const title = text
        .split("\n", 1)[0]
        .match(/੭\s*\.\s*([^—\n]+?)\s*—/)?.[1]
        ?.trim();
    if (title === "Carrinho") return "carrinho";
    if (title === "Drible") return "drible";
    if (title === "Cabeceio" || title === "Disputa de cabeceio") return "cabeceio";
    if (title === "Bloqueio") return "bloqueio";
    if (title === "Desarme") return "desarme";
    if (title === "Lateral" || title === "Escanteio") return "lateral";
    if (title === "Condução") return "correr";
    if (title === "Domínio") return "dominio";
    if (title === "Saída do goleiro") return "saidaGoleiro";
    if (title === "Passe curto" || title === "Passe longo") return "passe";
    if (title === "Defesa do goleiro" || title === "Defesa de pênalti" || title === "Lançamento do goleiro") return "goleiro";
    if (["Chute", "Chute colocado", "Cobrança de falta", "Pênalti", "Cobrança de pênalti"].includes(title ?? "")) return "chute";
    return undefined;
}

export function withRpBanner(embed: EmbedBuilder, text: string): { embeds: EmbedBuilder[]; files?: AttachmentBuilder[] } {
    const kind = rpBannerForText(text);
    if (!kind) return { embeds: [embed] };
    const { file, color } = RP_ACTION_BANNERS[kind];
    embed.setColor(color).setImage(`attachment://${file}`);
    return {
        embeds: [embed],
        files: [new AttachmentBuilder(path.resolve(__dirname, "../../assets/action-banners", file), { name: file })],
    };
}
