import {
    ActionRowBuilder,
    MessageFlags,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ButtonInteraction,
    type ModalSubmitInteraction,
} from "discord.js";
import type { dreemyrp_sheets as Sheet } from "@prisma/client";
import type DreemyClient from "../client";
import { FICHA_DEFAULT_COLOR } from "../ui/fichaBanner";

export const FICHA_LOOK_BUTTON = "ficha:look";
export const FICHA_LOOK_MODAL = "ficha:look:modal";

export type SheetLook = {
    bannerUrl: string | null;
    embedColor: number;
};

function statsObject(stats: unknown): Record<string, unknown> {
    if (!stats || typeof stats !== "object" || Array.isArray(stats)) return {};
    return { ...(stats as Record<string, unknown>) };
}

export function parseSheetLook(sheet: Pick<Sheet, "stats">): SheetLook {
    const stats = statsObject(sheet.stats);
    const rawUrl = typeof stats.bannerUrl === "string" ? stats.bannerUrl.trim() : "";
    const rawColor = Number(stats.embedColor);
    return {
        bannerUrl: rawUrl.startsWith("https://") ? rawUrl : null,
        embedColor: Number.isInteger(rawColor) && rawColor >= 0 && rawColor <= 0xffffff ? rawColor : FICHA_DEFAULT_COLOR,
    };
}

export function parseHexColor(raw: string): number | { error: string } {
    const hex = raw.trim().replace(/^#/, "");
    if (!hex) return FICHA_DEFAULT_COLOR;
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return { error: "Cor em hex de 6 dígitos, tipo 009c3b ou #FEDF00." };
    return Number.parseInt(hex, 16);
}

export function parseBannerUrl(raw: string): string | null | { error: string } {
    const url = raw.trim();
    if (!url || url.toLowerCase() === "padrao") return null;
    if (url.length > 500) return { error: "URL grande demais." };
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") return { error: "A URL do banner tem que ser https." };
        return parsed.toString();
    } catch {
        return { error: "URL inválida." };
    }
}

export function lookModal(sheet: Pick<Sheet, "stats">): ModalBuilder {
    const look = parseSheetLook(sheet);
    return new ModalBuilder()
        .setCustomId(FICHA_LOOK_MODAL)
        .setTitle("Visual da ficha")
        .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
                (() => {
                    const input = new TextInputBuilder()
                        .setCustomId("banner")
                        .setLabel("Banner (URL https ou padrao)")
                        .setStyle(TextInputStyle.Short)
                        .setRequired(false)
                        .setMaxLength(500)
                        .setPlaceholder("https://… ou padrao");
                    if (look.bannerUrl) input.setValue(look.bannerUrl);
                    return input;
                })(),
            ),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
                new TextInputBuilder()
                    .setCustomId("cor")
                    .setLabel("Cor da barra (hex)")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)
                    .setMaxLength(7)
                    .setPlaceholder("009c3b")
                    .setValue(look.embedColor.toString(16).padStart(6, "0")),
            ),
        );
}

export async function handleFichaLookButton(client: DreemyClient, interaction: ButtonInteraction): Promise<void> {
    const sheet = await client.prisma.dreemyrp_sheets.findUnique({ where: { discordId: interaction.user.id } });
    if (!sheet) {
        await interaction.reply({ content: "Crie sua ficha no menu de `/ficha`.", flags: MessageFlags.Ephemeral });
        return;
    }
    await interaction.showModal(lookModal(sheet));
}

export async function saveSheetLook(client: DreemyClient, sheet: Sheet, bannerUrl: string | null, embedColor: number): Promise<Sheet> {
    const [updated] = await client.prisma.$queryRaw<Sheet[]>`UPDATE dreemyrp_sheets
        SET stats = CASE WHEN jsonb_typeof(stats) = 'object' THEN stats ELSE '{}'::jsonb END
            || jsonb_build_object('bannerUrl', ${bannerUrl ?? ""}::text, 'embedColor', ${embedColor}::integer)
        WHERE uuid = ${sheet.uuid}
        RETURNING *`;
    if (!updated) throw new Error("Ficha não encontrada ao salvar o visual.");
    return updated;
}

export async function handleFichaLookModal(client: DreemyClient, interaction: ModalSubmitInteraction): Promise<void> {
    const sheet = await client.prisma.dreemyrp_sheets.findUnique({ where: { discordId: interaction.user.id } });
    if (!sheet) {
        await interaction.reply({ content: "Crie sua ficha no menu de `/ficha`.", flags: MessageFlags.Ephemeral });
        return;
    }
    const banner = parseBannerUrl(interaction.fields.getTextInputValue("banner"));
    if (banner && typeof banner === "object" && "error" in banner) {
        await interaction.reply({ content: banner.error, flags: MessageFlags.Ephemeral });
        return;
    }
    const color = parseHexColor(interaction.fields.getTextInputValue("cor"));
    if (typeof color === "object") {
        await interaction.reply({ content: color.error, flags: MessageFlags.Ephemeral });
        return;
    }
    await saveSheetLook(client, sheet, banner ?? null, color);
    await interaction.reply({
        content: "Visual da ficha atualizado. Abre `/ficha` de novo para ver.",
        flags: MessageFlags.Ephemeral,
    });
}
