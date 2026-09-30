import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, type User } from "discord.js";
import type { dreemyrp_sheets } from "@prisma/client";
import {
    ATTR_GROUPS,
    DIE_MAX_TRAINED,
    RP_ATTR_LABEL,
    RP_POSITION_LABEL,
    TRAINABLE_SLOTS,
    XP_DAILY_CAP,
    skillCaption,
    type RpAttr,
    type RpPosition,
    type RpSkillId,
} from "../config/rp";
import { COLORS, brandFooter } from "../ui/theme";
import { parseDice } from "./store";
import type DreemyClient from "../client";

function attrLine(sheet: dreemyrp_sheets, attr: RpAttr): string {
    const dice = parseDice(sheet.dice);
    const trained = sheet.trained.includes(attr);
    const label = RP_ATTR_LABEL[attr];
    return trained ? `${label}  ·  d${dice[attr]}  ·  treinado` : `${label}  ·  d${dice[attr]}`;
}

export function sheetEmbed(client: DreemyClient, user: User, sheet: dreemyrp_sheets): EmbedBuilder {
    const position = RP_POSITION_LABEL[sheet.position as RpPosition] ?? sheet.position;
    const skill = sheet.skillId ? skillCaption(sheet.skillId as RpSkillId) : "Sem habilidade";
    const stateParts = [`XP **${sheet.xp}**`, `treináveis **${sheet.trained.length}/${TRAINABLE_SLOTS}**`];
    if (sheet.injuryGames > 0) stateParts.push(`lesão **${sheet.injuryGames}** jogo(s)`);

    const embed = new EmbedBuilder()
        .setTitle(position)
        .setColor(COLORS.win)
        .setAuthor({ name: user.displayName, iconURL: user.displayAvatarURL({ size: 64 }) })
        .setDescription(`${sheet.fintas}★ · ${skill}`)
        .addFields({ name: "Estado", value: stateParts.join(" · ") })
        .setFooter(
            brandFooter(
                client,
                sheet.xp >= 1
                    ? `${sheet.xpToday}/${XP_DAILY_CAP} XP hoje`
                    : `0 XP hoje · ganha ao terminar jogo oficial (teto ${XP_DAILY_CAP})`,
            ),
        );

    for (const group of ATTR_GROUPS) {
        embed.addFields({
            name: group.name,
            value: group.attrs.map((attr) => attrLine(sheet, attr)).join("\n"),
        });
    }
    return embed;
}

export function trainButton(customId: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId).setLabel("Treinar").setStyle(ButtonStyle.Success),
    );
}

export function trainSelect(customId: string, sheet: dreemyrp_sheets): ActionRowBuilder<StringSelectMenuBuilder> {
    const dice = parseDice(sheet.dice);
    const options = (Object.keys(RP_ATTR_LABEL) as RpAttr[])
        .filter((attr) => dice[attr] < DIE_MAX_TRAINED)
        .map((attr) => ({
            label: RP_ATTR_LABEL[attr].slice(0, 100),
            value: attr,
            description: sheet.trained.includes(attr) ? `d${dice[attr]} · já treinado`.slice(0, 100) : `d${dice[attr]}`.slice(0, 100),
        }));
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder("Qual atributo subir?").addOptions(options),
    );
}

export function confirmThirdSlot(confirmId: string, cancelId: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(confirmId).setLabel("Confirmar 3º treino").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(cancelId).setLabel("Cancelar").setStyle(ButtonStyle.Secondary),
    );
}

export function thirdSlotEmbed(attr: RpAttr): EmbedBuilder {
    return new EmbedBuilder()
        .setColor(COLORS.danger)
        .setTitle("Terceiro atributo treinável")
        .setDescription(`**${RP_ATTR_LABEL[attr]}** vai ocupar o último slot. Não volta atrás sem redistribuir.\nConfirma?`);
}
