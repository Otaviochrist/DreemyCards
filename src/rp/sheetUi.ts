import { trainingCost } from "./promise";
import { sheetNationality, nationalityLabel } from "../config/nationalities";
import { sheetPlayerName } from "./sheetIdentity";
import { ActionRowBuilder, type AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown, StringSelectMenuBuilder, type User } from "discord.js";
import type { dreemyrp_sheets } from "@prisma/client";
import { ATTR_GROUPS, RP_ATTR_LABEL, RP_POSITION_LABEL, TRAINABLE_SLOTS, skillCaption, type RpAttr, type RpPosition, type RpSkillId } from "../config/rp";
import { brandFooter } from "../ui/theme";
import { FICHA_BANNER_FILE, fichaBannerAttachment } from "../ui/fichaBanner";
import { FICHA_LOOK_BUTTON, parseSheetLook } from "./sheetLook";
import { parseDice, parseTrained, trainingXpProgress } from "./store";
import type DreemyClient from "../client";
import { FICHA_HUB_OPTIONS, fichaHubChoices } from "./fichaHub";
import {
    FICHA_HUB_BANNER_FILE,
    FICHA_HUB_COLOR,
    FICHA_WELCOME_COLOR,
    FICHA_WELCOME_FILE,
    POSITION_EMOJI,
    fichaTrainingBannerAttachment,
} from "./sheetBanners";
import { trainSelect, trainingSelectionEmbed } from "./sheetTrainingUi";

/** Fachada: banners, treino e posição moram em `sheetBanners`, `sheetTrainingUi` e `sheetPositionUi`. */
export type { FichaHubAction } from "./fichaHub";
export { FICHA_HUB_OPTIONS, fichaHubChoices };
export * from "./sheetBanners";
export * from "./sheetTrainingUi";
export * from "./sheetPositionUi";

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
    const trained = parseTrained(sheet.trained).includes(attr);
    const chip = trained ? "  `T`" : "";
    return `> ${attrIndex(attr)}. ${RP_ATTR_LABEL[attr]}  ·  d${dice[attr]}${chip}`;
}

export function sheetEmbed(client: DreemyClient, user: User, sheet: dreemyrp_sheets, page = 0, showNextStep = false): EmbedBuilder {
    const safePage = page === 1 ? 1 : 0;
    const position = (sheet.position as RpPosition) ?? sheet.position;
    const skill = sheet.skillId ? skillCaption(sheet.skillId as RpSkillId) : "Sem habilidade";
    const look = parseSheetLook(sheet);
    const head = [
        escapeMarkdown(sheetPlayerName(sheet.stats) ?? user.displayName),
        sheetNationality(sheet.stats) ? nationalityLabel(sheetNationality(sheet.stats)!) : null,
        `${sheet.fintas}★`,
        skill,
        sheet.promiseFaces?.length ? "Promessa" : null,
        `treináveis **${parseTrained(sheet.trained).length}/${TRAINABLE_SLOTS}**`,
        sheet.injuryGames > 0 ? `lesão **${sheet.injuryGames}**` : null,
    ]
        .filter(Boolean)
        .join(" · ");
    const groups = PAGE_GROUPS[safePage]
        .map((group) => `*_${group.name}\n${group.attrs.map((attr) => attrLine(sheet, attr)).join("\n")}_*`)
        .join("\n\n");

    const embed = new EmbedBuilder()
        .setTitle(heroTitle(position))
        .setColor(look.embedColor)
        .setDescription(`*_${head}_*\n\n${groups}`)
        .setImage(look.bannerUrl ?? `attachment://${FICHA_BANNER_FILE}`)
        .setFooter(brandFooter(client, `${safePage + 1}/${FICHA_PAGE_COUNT} · ${trainingXpProgress(sheet.xp, sheet.promiseDiscounts)}`));
    if (showNextStep) {
        embed.addFields({
            name: "Próximo passo",
            value: "Use `/clube` → *Assumir clube* para entrar em um clube disponível ou peça um convite a um dono. Os jogos oficiais são agendados pela staff; quando houver um jogo aberto, use `/partida iniciar`.",
        });
    }
    return embed;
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


export function sheetPayload(
    client: DreemyClient,
    user: User,
    sheet: dreemyrp_sheets,
    ids: { prev: string; next: string; select: string },
    page: number,
    canTrain: boolean,
    ownSheet: boolean,
    showNextStep = false,
    showTrainingPrompt = false,
): {
    embeds: EmbedBuilder[];
    files: AttachmentBuilder[];
    components: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[];
} {
    const look = parseSheetLook(sheet);
    const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = showTrainingPrompt
        ? []
        : [sheetPageButtons(ids.prev, ids.next, page)];
    if (ownSheet && !showTrainingPrompt) {
        rows.push(
            new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder().setCustomId(FICHA_LOOK_BUTTON).setLabel("Visual").setStyle(ButtonStyle.Secondary),
            ),
        );
    }
    if (canTrain && sheet.xp >= trainingCost(sheet.promiseDiscounts)) {
        const select = trainSelect(ids.select, sheet);
        if (select.components[0].options.length > 0) rows.push(select);
    }
    const embeds = showTrainingPrompt ? [trainingSelectionEmbed(sheet)] : [sheetEmbed(client, user, sheet, page, showNextStep)];
    return {
        embeds,
        files: showTrainingPrompt ? [fichaTrainingBannerAttachment()] : look.bannerUrl ? [] : [fichaBannerAttachment()],
        components: rows,
    };
}


export function sheetHubEmbed(hasSheet: boolean, needsSetup = false, _sheet?: dreemyrp_sheets | null): EmbedBuilder {
    const onboarding = !hasSheet || needsSetup;
    const setupAction = needsSetup ? "Configurar ficha" : "Criar ficha";
    const setupInstruction = needsSetup
        ? `Seu progresso foi resetado. Escolha **${setupAction}** no menu para configurar sua ficha novamente.`
        : `Para começar, escolha **${setupAction}** no menu abaixo.`;
    const commandGuide = [
        "> ╰┈➤ Ver ficha ⎯ Acesse sua ficha para consultar atributos, treinos e visual.",
        "> \u200B",
        "> ╰┈➤ Carreira ⎯ Veja jogos, gols e estatísticas oficiais, suas ou de outro jogador.",
        "> \u200B",
        "> ╰┈➤ Atribuir treino ⎯ Escolha um atributo para treinar.",
        "> \u200B",
        "> ╰┈➤ Treinar ⎯ O treino concede +1 XP na maioria das vezes; partidas oficiais dão +1 XP. A cada 5 XP, aumente um dado em +1.",
        "> \u200B",
        "> ╰┈➤ Redistribuir ⎯ Você terá uma segunda chance de escolher seus três atributos treináveis (**1ª vez grátis**).",
        "> \u200B",
        "> 📖 Selecione uma opção no menu abaixo para abrir sua ficha, treinar ou redistribuir seus atributos.",
    ].join("\n");
    const embed = new EmbedBuilder()
        .setTitle(onboarding ? "›ㆍ◟⚽ㆍ𝚂eja bem-vindo ao nosso 𝚂ervidor!ㆍ◜" : "⌕﹕📘﹒﹒✧﹐Comandos ⎯ Ficha ര")
        .setColor(onboarding ? FICHA_WELCOME_COLOR : FICHA_HUB_COLOR)
        .setDescription(
            onboarding
                ? `> _・╰─► ⊹₊ \`⚽\`˚‧ No RP, você cria um jogador de futebol, escolhe posição e habilidade, evolui seus atributos com treinos e participa de partidas narradas com outros membros._\n\n> _・╰─► ⊹₊ \`⚽\`˚‧ ${setupInstruction} Depois, selecione sua posição e habilidade. Com a ficha pronta, use \`/clube\` → *Assumir clube* para entrar em um clube ou peça um convite ao dono. Os jogos oficiais são agendados pela staff; quando houver uma partida aberta, o dono do clube pode iniciar com \`/partida iniciar\`._`
                : commandGuide,
        );
    if (onboarding) embed.setImage(`attachment://${FICHA_WELCOME_FILE}`);
    else embed.setImage(`attachment://${FICHA_HUB_BANNER_FILE}`);
    return embed;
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
