import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonInteraction,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
    ModalBuilder,
    ModalSubmitInteraction,
    TextInputBuilder,
    TextInputStyle,
} from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import path from "node:path";
import type DreemyClient from "../client";
import { COLORS } from "../ui/theme";

export const MONEY_LOOK_BUTTON = "money:look";
export const MONEY_LOOK_MODAL = "money:look:modal";
export const MONEY_BANNER_FILE = "c55081fc9c5f4117383d91bab699901d.jpg";

export type MoneyLook = { bannerUrl: string | null; embedColor: number };

function objectValue(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return { ...(value as Record<string, unknown>) };
}

export function parseMoneyLook(functionalities: unknown): MoneyLook {
    const raw = objectValue(objectValue(functionalities).moneyLook);
    const bannerUrl = typeof raw.bannerUrl === "string" && raw.bannerUrl.startsWith("https://") ? raw.bannerUrl : null;
    const color = Number(raw.embedColor);
    return {
        bannerUrl,
        embedColor: Number.isInteger(color) && color >= 0 && color <= 0xffffff ? color : COLORS.money,
    };
}

export function parseMoneyColor(raw: string): number | { error: string } {
    const hex = raw.trim().replace(/^#/, "");
    if (!hex) return COLORS.money;
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return { error: "Cor em hex de 6 dígitos, tipo 1f8f5f ou #1f8f5f." };
    return Number.parseInt(hex, 16);
}

export function parseMoneyBanner(raw: string): string | null | { error: string } {
    const url = raw.trim();
    if (!url || url.toLowerCase() === "padrao") return null;
    if (url.length > 500) return { error: "URL grande demais." };
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") return { error: "A URL do banner precisa ser https." };
        return parsed.toString();
    } catch {
        return { error: "URL de banner inválida." };
    }
}

export function moneyLookAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", MONEY_BANNER_FILE), { name: MONEY_BANNER_FILE });
}

export function moneyLookButton(): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(MONEY_LOOK_BUTTON).setLabel("Visual").setStyle(ButtonStyle.Secondary),
    );
}

export function moneyLookModal(look: MoneyLook): ModalBuilder {
    return new ModalBuilder()
        .setCustomId(MONEY_LOOK_MODAL)
        .setTitle("Visual do saldo")
        .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
                new TextInputBuilder()
                    .setCustomId("banner")
                    .setLabel("Banner (URL https ou padrao)")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)
                    .setMaxLength(500)
                    .setPlaceholder("https://... ou padrao")
                    .setValue(look.bannerUrl ?? "padrao"),
            ),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
                new TextInputBuilder()
                    .setCustomId("cor")
                    .setLabel("Cor do embed (hex)")
                    .setStyle(TextInputStyle.Short)
                    .setRequired(false)
                    .setMaxLength(7)
                    .setPlaceholder("1f8f5f")
                    .setValue(look.embedColor.toString(16).padStart(6, "0")),
            ),
        );
}

export async function handleMoneyLookButton(client: DreemyClient, interaction: ButtonInteraction): Promise<void> {
    const user = await client.prisma.dreemycards_users.findUnique({
        where: { id: interaction.user.id },
        select: { functionalities: true },
    });
    if (!user) {
        await interaction.reply({ content: "Você precisa criar um time com `/registrar`.", flags: MessageFlags.Ephemeral });
        return;
    }
    await interaction.showModal(moneyLookModal(parseMoneyLook(user.functionalities)));
}

export async function handleMoneyLookModal(client: DreemyClient, interaction: ModalSubmitInteraction): Promise<void> {
    const user = await client.prisma.dreemycards_users.findUnique({
        where: { id: interaction.user.id },
        select: { uuid: true, functionalities: true },
    });
    if (!user) {
        await interaction.reply({ content: "Você precisa criar um time com `/registrar`.", flags: MessageFlags.Ephemeral });
        return;
    }
    const banner = parseMoneyBanner(interaction.fields.getTextInputValue("banner"));
    if (banner && typeof banner === "object" && "error" in banner) {
        await interaction.reply({ content: banner.error, flags: MessageFlags.Ephemeral });
        return;
    }
    const color = parseMoneyColor(interaction.fields.getTextInputValue("cor"));
    if (typeof color === "object") {
        await interaction.reply({ content: color.error, flags: MessageFlags.Ephemeral });
        return;
    }
    const functionalities = { ...objectValue(user.functionalities), moneyLook: { bannerUrl: banner ?? "", embedColor: color } };
    await client.prisma.dreemycards_users.update({
        where: { uuid: user.uuid },
        data: { functionalities: functionalities as InputJsonValue },
    });
    await interaction.reply({ content: "Visual do `/money` atualizado.", flags: MessageFlags.Ephemeral });
}
