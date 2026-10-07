import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    StringSelectMenuBuilder,
    type User,
} from "discord.js";
import type { dreemyrp_sheets } from "@prisma/client";
import {
    ATTR_GROUPS,
    DIE_MAX_TRAINED,
    RP_ATTR_LABEL,
    RP_POSITIONS,
    RP_POSITION_LABEL,
    RP_SKILLS,
    TRAINABLE_SLOTS,
    XP_DAILY_CAP,
    skillCaption,
    type RpAttr,
    type RpPosition,
    type RpSkillId,
} from "../config/rp";
import { COLORS, brandFooter, sceneErrorEmbed } from "../ui/theme";
import { FICHA_BANNER_FILE, fichaBannerAttachment } from "../ui/fichaBanner";
import { FICHA_LOOK_BUTTON, parseSheetLook } from "./sheetLook";
import { parseDice } from "./store";
import type DreemyClient from "../client";
import { FICHA_HUB_OPTIONS, fichaHubChoices } from "./fichaHub";

export type { FichaHubAction } from "./fichaHub";
export { FICHA_HUB_OPTIONS, fichaHubChoices };

const POSITION_EMOJI: Record<RpPosition, string> = {
    gk: "🧤",
    zag: "🛡️",
    mc: "🎯",
    p: "💨",
    ca: "⚽",
};

/** Título do Discord não muda de fonte — negrito matemático deixa o nome mais grosso. */
function heroName(text: string): string {
    const upper = "𝗔".codePointAt(0)!;
    const lower = "𝗮".codePointAt(0)!;
    return [...text]
        .map((char) => {
            if (char >= "A" && char <= "Z") return String.fromCodePoint(upper + (char.charCodeAt(0) - 65));
            if (char >= "a" && char <= "z") return String.fromCodePoint(lower + (char.charCodeAt(0) - 97));
            return char;
        })
        .join("");
}

function heroTitle(position: RpPosition | string): string {
    const key = position in POSITION_EMOJI ? (position as RpPosition) : null;
    const label = key ? RP_POSITION_LABEL[key] : String(position);
    const emoji = key ? POSITION_EMOJI[key] : "⚽";
    return `𝐳ᶻ﹒꒷꒦﹑${heroName(label)}﹐\`${emoji}\`﹒水`;
}

export const FICHA_PAGE_COUNT = 2;
const PAGE_GROUPS = [
    [ATTR_GROUPS[0], ATTR_GROUPS[1]],
    [ATTR_GROUPS[2], ATTR_GROUPS[3]],
] as const;

function attrIndex(attr: RpAttr): number {
    let index = 1;
    for (const group of ATTR_GROUPS) {
        for (const item of group.attrs) {
            if (item === attr) return index;
            index += 1;
        }
    }
    return index;
}

function attrLine(sheet: dreemyrp_sheets, attr: RpAttr): string {
    const dice = parseDice(sheet.dice);
    const trained = sheet.trained.includes(attr);
    const chip = trained ? "  `T`" : "";
    return `> ${attrIndex(attr)}. ${RP_ATTR_LABEL[attr]}  ·  d${dice[attr]}${chip}`;
}

export function sheetEmbed(client: DreemyClient, user: User, sheet: dreemyrp_sheets, page = 0): EmbedBuilder {
    const safePage = page === 1 ? 1 : 0;
    const position = (sheet.position as RpPosition) ?? sheet.position;
    const skill = sheet.skillId ? skillCaption(sheet.skillId as RpSkillId) : "Sem habilidade";
    const look = parseSheetLook(sheet);
    const head = [
        user.displayName,
        `${sheet.fintas}★`,
        skill,
        `treináveis **${sheet.trained.length}/${TRAINABLE_SLOTS}**`,
        sheet.injuryGames > 0 ? `lesão **${sheet.injuryGames}**` : null,
    ]
        .filter(Boolean)
        .join(" · ");
    const groups = PAGE_GROUPS[safePage]
        .map((group) => `*_${group.name}\n${group.attrs.map((attr) => attrLine(sheet, attr)).join("\n")}_*`)
        .join("\n\n");

    return new EmbedBuilder()
        .setTitle(heroTitle(position))
        .setColor(look.embedColor)
        .setDescription(`*_${head}_*\n\n${groups}`)
        .setImage(look.bannerUrl ?? `attachment://${FICHA_BANNER_FILE}`)
        .setFooter(
            brandFooter(
                client,
                `${safePage + 1}/${FICHA_PAGE_COUNT} · ${
                    sheet.xp >= 1 ? `${sheet.xpToday}/${XP_DAILY_CAP} XP hoje` : `0 XP hoje · teto ${XP_DAILY_CAP}`
                }`,
            ),
        );
}

export function sheetPageButtons(prevId: string, nextId: string, page: number): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(prevId)
            .setLabel("‹")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page <= 0),
        new ButtonBuilder()
            .setCustomId(`${nextId}:label`)
            .setLabel(`${page + 1}/${FICHA_PAGE_COUNT}`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(true),
        new ButtonBuilder()
            .setCustomId(nextId)
            .setLabel("›")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(page >= FICHA_PAGE_COUNT - 1),
    );
}

export function trainSelect(customId: string, sheet: dreemyrp_sheets): ActionRowBuilder<StringSelectMenuBuilder> {
    const dice = parseDice(sheet.dice);
    const options = (Object.keys(RP_ATTR_LABEL) as RpAttr[])
        .filter((attr) => dice[attr] < DIE_MAX_TRAINED)
        .map((attr) => ({
            label: `${attrIndex(attr)}. ${RP_ATTR_LABEL[attr]}`.slice(0, 100),
            value: attr,
            description: (sheet.trained.includes(attr) ? `d${dice[attr]} · T` : `d${dice[attr]}`).slice(0, 100),
        }));
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder("Selecionar atributo para treinar...").addOptions(options),
    );
}

export function sheetPayload(
    client: DreemyClient,
    user: User,
    sheet: dreemyrp_sheets,
    ids: { prev: string; next: string; select: string },
    page: number,
    canTrain: boolean,
    ownSheet: boolean,
): {
    embeds: EmbedBuilder[];
    files: AttachmentBuilder[];
    components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[];
} {
    const look = parseSheetLook(sheet);
    const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [sheetPageButtons(ids.prev, ids.next, page)];
    if (ownSheet) {
        rows.push(
            new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder().setCustomId(FICHA_LOOK_BUTTON).setLabel("Visual").setStyle(ButtonStyle.Secondary),
            ),
        );
    }
    if (canTrain && sheet.xp >= 1) {
        const select = trainSelect(ids.select, sheet);
        if (select.components[0].options.length > 0) rows.push(select);
    }
    return {
        embeds: [sheetEmbed(client, user, sheet, page)],
        files: look.bannerUrl ? [] : [fichaBannerAttachment()],
        components: rows,
    };
}

export function confirmRow(confirmId: string, cancelId: string, confirmLabel: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(confirmId).setLabel(confirmLabel).setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(cancelId).setLabel("Cancelar").setStyle(ButtonStyle.Secondary),
    );
}

export function confirmThirdSlot(confirmId: string, cancelId: string): ActionRowBuilder<ButtonBuilder> {
    return confirmRow(confirmId, cancelId, "Confirmar 3º treino");
}

export function thirdSlotEmbed(attr: RpAttr): EmbedBuilder {
    return sceneErrorEmbed({
        title: "Terceiro atributo treinável",
        cause: `**${RP_ATTR_LABEL[attr]}** vai ocupar o último slot. Não volta atrás sem redistribuir.`,
        command: "/ficha",
    }).setColor(COLORS.warning);
}

export function trainErrorEmbed(cause: string): EmbedBuilder {
    return sceneErrorEmbed({ title: "Treino bloqueado", cause, command: "/ficha" });
}

export function sheetHubEmbed(hasSheet: boolean, needsSetup = false): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(needsSetup ? "Configurar ficha" : hasSheet ? "Ficha" : "Começar no RP")
        .setColor(COLORS.win)
        .setDescription(
            needsSetup
                ? "Seu progresso foi resetado. Escolha uma posição e uma habilidade para voltar a jogar."
                : hasSheet
                  ? "Escolha o que fazer com a sua ficha."
                  : "Você ainda não tem ficha. Crie a sua para jogar amistoso, clube e partida.",
        );
}

export function sheetHubSelect(customId: string, hasSheet: boolean, needsSetup = false): ActionRowBuilder<StringSelectMenuBuilder> {
    const choices = fichaHubChoices(hasSheet, needsSetup);
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder(needsSetup ? "Configurar ficha" : hasSheet ? "O que você quer fazer?" : "Criar ficha")
            .addOptions(
                choices.map((option) => ({
                    label: option.label,
                    value: option.value,
                    description: option.description.slice(0, 100),
                })),
            ),
    );
}

export function createPositionSelect(customId: string): ActionRowBuilder<StringSelectMenuBuilder> {
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder("Escolher posição")
            .addOptions(RP_POSITIONS.map((pos) => ({ label: RP_POSITION_LABEL[pos], value: pos }))),
    );
}

export function createSkillSelect(customId: string): ActionRowBuilder<StringSelectMenuBuilder> {
    const ids = Object.keys(RP_SKILLS) as RpSkillId[];
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder("Escolher habilidade")
            .addOptions(
                ids.slice(0, 25).map((id) => ({
                    label: RP_SKILLS[id].name.slice(0, 100),
                    value: id,
                    description: skillCaption(id).slice(0, 100),
                })),
            ),
    );
}

export function createStepEmbed(step: "posicao" | "habilidade"): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(step === "posicao" ? "Nova ficha · posição" : "Nova ficha · habilidade")
        .setColor(COLORS.win)
        .setDescription(
            step === "posicao" ? "A posição é fixa depois de criar." : "Uma habilidade inicial. Dá para treinar atributos depois.",
        );
}
