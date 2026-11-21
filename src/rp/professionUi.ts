import path from "node:path";
import { ActionRowBuilder, AttachmentBuilder, EmbedBuilder, StringSelectMenuBuilder } from "discord.js";
import { nationalityByCode, nationalityLabel } from "../config/nationalities";
import { PROFESSIONS } from "./profession";
import { influencerHubChoices } from "./fichaHub";
import type { InfluencerProfile } from "./influencerService";
import { confirmRow } from "./sheetUi";

export const PROFESSION_BANNER_FILE = "ficha-profession.jpg";
/** Azul-esverdeado do céu e das palmeiras do banner (#6B9AA6). */
const PROFESSION_COLOR = 0x6b9aa6;

export function professionPayload(customId: string) {
    return {
        content: "",
        embeds: [
            new EmbedBuilder()
                .setTitle("_〟◜﹕Escolha sua profissão ₍ 電 ₎._")
                .setColor(PROFESSION_COLOR)
                .setDescription(
                    PROFESSIONS.map(({ label, description }) => `> _➤ **${label}** ⸺ ${description}_`).join("\n") +
                        "\n\n*Escolha uma profissão no menu abaixo.*",
                )
                .setImage(`attachment://${PROFESSION_BANNER_FILE}`),
        ],
        components: [
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(customId)
                    .setPlaceholder("Escolher profissão")
                    .addOptions(PROFESSIONS.map(({ value, label, description }) => ({ value, label, description }))),
            ),
        ],
        files: [
            new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", PROFESSION_BANNER_FILE), {
                name: PROFESSION_BANNER_FILE,
            }),
        ],
        attachments: [],
    };
}

export function influencerProfileEmbed(profile: Pick<InfluencerProfile, "name" | "gender" | "nationality">): EmbedBuilder {
    const country = nationalityByCode(profile.nationality);
    return new EmbedBuilder()
        .setTitle("_〟◜﹕Seu perfil ₍ 電 ₎._")
        .setColor(PROFESSION_COLOR)
        .setDescription(
            [
                `> _➤ **Nome** ⸺ ${profile.name}_`,
                `> _➤ **Profissão** ⸺ Influencer_`,
                `> _➤ **Gênero** ⸺ ${profile.gender === "mulher" ? "Mulher" : "Homem"}_`,
                `> _➤ **Nacionalidade** ⸺ ${country ? nationalityLabel(country) : profile.nationality}_`,
            ].join("\n"),
        );
}

export function influencerHubPayload(customId: string, profile: Pick<InfluencerProfile, "name" | "gender" | "nationality">) {
    return {
        content: "",
        embeds: [influencerProfileEmbed(profile)],
        components: [
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId(customId)
                    .setPlaceholder("Escolher ação")
                    .addOptions(influencerHubChoices()),
            ),
        ],
        files: [],
        attachments: [],
    };
}

export function influencerCloseConfirmPayload(confirmId: string, cancelId: string) {
    return {
        content: "",
        embeds: [
            new EmbedBuilder()
                .setTitle("_〟◜﹕Encerrar cadastro ₍ 電 ₎._")
                .setColor(PROFESSION_COLOR)
                .setDescription("> _➤ O perfil de Influencer será apagado e os cargos serão removidos. Depois você poderá escolher a profissão de novo._"),
        ],
        components: [confirmRow(confirmId, cancelId, "Encerrar cadastro")],
        files: [],
        attachments: [],
    };
}

export function influencerClosedPayload() {
    return {
        content: "",
        embeds: [
            new EmbedBuilder()
                .setTitle("_〟◜﹕Cadastro encerrado ₍ 電 ₎._")
                .setColor(PROFESSION_COLOR)
                .setDescription("> _➤ Abra `/ficha` para escolher a profissão de novo._"),
        ],
        components: [],
        files: [],
        attachments: [],
    };
}
