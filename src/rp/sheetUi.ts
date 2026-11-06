import { trainingCost } from "./promise";
import { sheetNationality, nationalityLabel } from "../config/nationalities";
import { sheetPlayerName } from "./sheetIdentity";
import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    escapeMarkdown,
    StringSelectMenuBuilder,
    type User,
} from "discord.js";
import path from "node:path";
import type { dreemyrp_sheets } from "@prisma/client";
import {
    ATTR_GROUPS,
    DIE_MAX_TRAINED,
    RP_ATTR_LABEL,
    RP_POSITIONS,
    RP_POSITION_LABEL,
    RP_SKILLS,
    TRAINABLE_SLOTS,
    skillCaption,
    type RpAttr,
    type RpPosition,
    type RpSkillId,
} from "../config/rp";
import { COLORS, brandFooter, sceneErrorEmbed } from "../ui/theme";
import { FICHA_BANNER_FILE, fichaBannerAttachment } from "../ui/fichaBanner";
import { FICHA_LOOK_BUTTON, parseSheetLook } from "./sheetLook";
import { parseDice, parseTrained, trainingXpProgress, type TrainingOutcome } from "./store";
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

const POSITION_BANNER_FILE: Record<RpPosition, string> = {
    gk: "goleiro.jpg",
    zag: "zagueiro.jpg",
    mc: "meio-campo.jpg",
    p: "ponta.jpg",
    ca: "ataque.jpg",
};

export const FICHA_WELCOME_FILE = "ficha-welcome.jpg";
export const FICHA_SKILLS_FILE = "ficha-skills.jpg";
export const FICHA_HUB_BANNER_FILE = "ficha-hub-banner.jpg";
export const FICHA_TRAINING_BANNER_FILE = "training-banner.png";
export const FICHA_TRAINING_RESULT_BANNER_FILE = "training-result-banner.jpg";
export const FICHA_RESET_BANNER_FILE = "ficha-reset-banner.png";

export function fichaWelcomeAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", FICHA_WELCOME_FILE), {
        name: FICHA_WELCOME_FILE,
    });
}

export function fichaSkillsAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", FICHA_SKILLS_FILE), {
        name: FICHA_SKILLS_FILE,
    });
}

export function fichaHubBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_HUB_BANNER_FILE), { name: FICHA_HUB_BANNER_FILE });
}

export function fichaTrainingBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_TRAINING_BANNER_FILE), {
        name: FICHA_TRAINING_BANNER_FILE,
    });
}

export function fichaTrainingResultBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_TRAINING_RESULT_BANNER_FILE), {
        name: FICHA_TRAINING_RESULT_BANNER_FILE,
    });
}

export function fichaResetBannerAttachment(): AttachmentBuilder {
    return new AttachmentBuilder(path.join(process.cwd(), "assets", FICHA_RESET_BANNER_FILE), { name: FICHA_RESET_BANNER_FILE });
}

const POSITION_EMBED_COLOR: Record<RpPosition, number> = {
    gk: 0x147d83,
    zag: 0x3478c5,
    mc: 0x7759b8,
    p: 0xe98a3a,
    ca: 0xc62828,
};

const FICHA_WELCOME_COLOR = 0xc56e78;
export const FICHA_HUB_COLOR = 0x253b5b;

export function positionPreviewBanner(position: RpPosition): AttachmentBuilder {
    const filename = POSITION_BANNER_FILE[position];
    return new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", filename), { name: filename });
}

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

const POSITION_DESCRIPTIONS: Record<RpPosition, string> = {
    gk: "O goleiro é a última linha de defesa. Protege o gol contra finalizações e ajuda a iniciar as jogadas com passes e lançamentos.",
    zag: "O zagueiro atua na defesa, marca os atacantes e tenta recuperar a bola com desarmes e disputas pelo alto.",
    mc: "O meio-campo conecta defesa e ataque. Ajuda a equipe com passes, domínio e condução da bola.",
    p: "O ponta joga pelos lados do campo, avança com velocidade e drible para criar oportunidades de ataque.",
    ca: "O centro-avante joga na frente dos meio-campistas e defensores. Busca espaços na defesa adversária e finaliza as jogadas para marcar gols.",
};

const POSITION_ADVANTAGE_LABEL: Record<RpPosition, string> = {
    gk: "defesa de goleiro",
    zag: "desarme",
    mc: "passe",
    p: "drible",
    ca: "chute normal e colocado",
};

export function positionPreviewEmbed(position: RpPosition, index: number): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(
            `${POSITION_EMOJI[position]} × • ❝ㅤㅤ __\`Posição - ${RP_POSITION_LABEL[position]} ${POSITION_EMOJI[position]}.\`__ㅤㅤ ❞ • × ${POSITION_EMOJI[position]}`,
        )
        .setColor(POSITION_EMBED_COLOR[position])
        .setImage(`attachment://${POSITION_BANNER_FILE[position]}`)
        .setDescription(
            `> _・╰─► ⊹₊ \`🏅\`˚‧ ${POSITION_DESCRIPTIONS[position]}_\n\n> _・╰─► ⊹₊ \`🏅\`˚‧ **Vantagem inicial:** +1 no dado de **${POSITION_ADVANTAGE_LABEL[position]}** (d12 → d13). Esse atributo já conta como 1 dos 3 espaços de treino._`,
        )
        .setFooter({
            text: `Posição ${index + 1}/${RP_POSITIONS.length} · fixa após concluir a ficha`,
        });
}

export function positionPreviewButtons(
    previousId: string,
    confirmId: string,
    nextId: string,
    index: number,
): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(previousId)
            .setLabel("<")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(index === 0),
        new ButtonBuilder().setCustomId(confirmId).setLabel("Confirmar escolha").setStyle(ButtonStyle.Success),
        new ButtonBuilder()
            .setCustomId(nextId)
            .setLabel(">")
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(index === RP_POSITIONS.length - 1),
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

export function createSkillStepEmbed(): EmbedBuilder {
    const skills = (Object.keys(RP_SKILLS) as RpSkillId[]).map((id) => {
        const { name } = RP_SKILLS[id];
        const effect = skillCaption(id).replace(`${name} · `, "");
        return `> _➤ **${name}** ⸺ ${effect}_`;
    });
    return new EmbedBuilder()
        .setTitle("_〟◜﹕Habilidades comuns ₍ 電 ₎._")
        .setColor(0x40536f)
        .setImage(`attachment://${FICHA_SKILLS_FILE}`)
        .setDescription(
            `${skills.join("\n")}\n\n*A vantagem da posição já ocupa 1 dos 3 espaços de treino. Escolha uma habilidade no menu abaixo.*`,
        );
}

export function creationRollPayload(kind: "promise" | "fintas", description: string, components: ReturnType<typeof confirmRow>[]) {
    const title = kind === "promise" ? "Sorteio de Promessa" : "Rolagem de Fintas";
    const filename = kind === "promise" ? "ficha-promise.png" : "ficha-fintas.png";
    return {
        content: "",
        embeds: [
            new EmbedBuilder()
                .setTitle(`_〟◜﹕${title} ₍ 電 ₎._`)
                .setColor(0x40536f)
                .setDescription(description)
                .setImage(`attachment://${filename}`),
        ],
        components,
        files: [new AttachmentBuilder(path.join(process.cwd(), "assets", "position-banners", filename), { name: filename })],
        attachments: [],
    };
}
