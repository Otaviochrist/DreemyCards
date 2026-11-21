import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } from "discord.js";
import type { dreemyrp_sheets } from "@prisma/client";
import { DIE_MAX_TRAINED, RP_ATTR_LABEL, type RpAttr } from "../config/rp";
import { COLORS, sceneErrorEmbed } from "../ui/theme";
import { trainingCost } from "./promise";
import { parseDice, parseTrained, trainingXpProgress, type TrainingOutcome } from "./store";
import { FICHA_RESET_BANNER_FILE, FICHA_TRAINING_BANNER_FILE, FICHA_TRAINING_RESULT_BANNER_FILE } from "./sheetBanners";

export function trainSelect(customId: string, sheet: dreemyrp_sheets): ActionRowBuilder<StringSelectMenuBuilder> {
    const dice = parseDice(sheet.dice);
    const trained = parseTrained(sheet.trained);
    const options = (Object.keys(RP_ATTR_LABEL) as RpAttr[])
        .filter((attr) => dice[attr] < DIE_MAX_TRAINED)
        .map((attr) => {
            const selectedSlot = trained.indexOf(attr);
            const slotCaption = selectedSlot >= 0 ? `${selectedSlot + 1}º atributo escolhido` : "Novo atributo";
            return {
                label: `${RP_ATTR_LABEL[attr]}${selectedSlot >= 0 ? ` (${selectedSlot + 1}º)` : ""}`.slice(0, 100),
                value: attr,
                description: `${slotCaption} · d${dice[attr]}`.slice(0, 100),
            };
        });
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder("Selecionar atributo...").addOptions(options),
    );
}

export function trainingSelectionEmbed(sheet: dreemyrp_sheets): EmbedBuilder {
    const dice = parseDice(sheet.dice);
    const trained = parseTrained(sheet.trained);
    const options = (Object.keys(RP_ATTR_LABEL) as RpAttr[])
        .filter((attr) => dice[attr] < DIE_MAX_TRAINED)
        .map((attr) => {
            const selectedSlot = trained.indexOf(attr);
            const slotCaption = selectedSlot >= 0 ? ` — **(${selectedSlot + 1}º atributo escolhido)**` : "";
            return `> ﹒› ${RP_ATTR_LABEL[attr]} · d${dice[attr]}${slotCaption}`;
        });
    const description = [
        "> ﹒⊂⊃ **Descrição:**",
        "> ㅤ",
        `> ﹒› Ao gastar ${trainingCost(sheet.promiseDiscounts)} XP, o dado do atributo escolhido aumenta em +1.`,
        `> ﹒› ${trainingXpProgress(sheet.xp, sheet.promiseDiscounts)}`,
        "> ㅤ",
        "> ﹒⊂⊃ **Opções:**",
        "> ㅤ",
        ...(options.length > 0 ? options : ["> ﹒› Nenhum atributo disponível para treinar."]),
    ].join("\n");

    return new EmbedBuilder()
        .setTitle("ıllı﹒⁉️ ｡ Selecionar ﹒ Atributo ⊂⊃")
        .setColor(0x42a5d5)
        .setDescription(description)
        .setImage(`attachment://${FICHA_TRAINING_BANNER_FILE}`);
}

export function trainingResultEmbed(outcome: TrainingOutcome, xp: number, discounts = 0): EmbedBuilder {
    const narratives: Record<TrainingOutcome, string> = {
        normal: "Você concluiu a sessão com foco e manteve a evolução no ritmo esperado.",
        poor: "O treino não encaixou hoje. Você se esforçou, mas não conseguiu avançar nesta sessão.",
        good: "Você teve um desempenho acima da média e aproveitou o treino para evoluir ainda mais.",
        injury: "Durante o treino, você sentiu um desconforto muscular e precisará ficar fora da próxima partida oficial.",
    };
    const effects: Record<TrainingOutcome, string> = {
        normal: "+1 XP para distribuir.",
        poor: "+0 XP para distribuir.",
        good: "+2 XP para distribuir.",
        injury: "Você ficará fora da próxima partida oficial por desconforto muscular.",
    };
    const description = [
        "> ﹒⊂⊃ **Descrição:**",
        "> ㅤ",
        `> ﹒› ${narratives[outcome]}`,
        "> ㅤ",
        "> ﹒⊂⊃ **Efeito:**",
        "> ㅤ",
        `> ﹒› ${effects[outcome]}`,
        "> ㅤ",
        `> ﹒› ${trainingXpProgress(xp, discounts)}`,
    ].join("\n");

    return new EmbedBuilder()
        .setTitle("ıllı﹒⁉️ ｡ Treino ﹒ Realizado ⊂⊃")
        .setColor(0x5c8838)
        .setDescription(description)
        .setImage(`attachment://${FICHA_TRAINING_RESULT_BANNER_FILE}`);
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

export function resetAttributeEmbed(promise = false): EmbedBuilder {
    const description = [
        "> *﹒⊂⊃ **Descrição:***",
        "> *ㅤ*",
        "> *﹒› Esta ação remove os aumentos dos atributos e restaura o progresso inicial da sua posição.*",
        "> *﹒› Seu XP será mantido.*",
        ...(promise ? ["> *﹒› Você poderá mover as três faces de Promessa. Os descontos restantes serão mantidos.*"] : []),
        "> *﹒› A primeira redistribuição é grátis; as próximas custam reais e o valor dobra a cada uso.*",
    ].join("\n");

    return new EmbedBuilder()
        .setTitle("ıllı﹒⁉️ ｡ Resetar ﹒ Atributo? ⊂⊃")
        .setColor(0xc7cdd4)
        .setDescription(description)
        .setImage(`attachment://${FICHA_RESET_BANNER_FILE}`);
}
