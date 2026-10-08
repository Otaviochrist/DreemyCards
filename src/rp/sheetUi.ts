import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    StringSelectMenuBuilder,
    type User,
} from "discord.js";
import path from "node:path";
import type { dreemyrp_sheets } from "@prisma/client";
import {
    ATTR_GROUPS,
    DIE_MAX_TRAINED,
    POSITION_STARTING_TRAINING,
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
import { parseDice, parseTrained } from "./store";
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

const POSITION_EMBED_COLOR: Record<RpPosition, number> = {
    gk: 0x147d83,
    zag: 0x3478c5,
    mc: 0x7759b8,
    p: 0xe98a3a,
    ca: 0xc62828,
};

const FICHA_WELCOME_COLOR = 0xc56e78;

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
        user.displayName,
        `${sheet.fintas}★`,
        skill,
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
        .setFooter(
            brandFooter(
                client,
                `${safePage + 1}/${FICHA_PAGE_COUNT} · ${
                    sheet.xp >= 1 ? `${sheet.xpToday}/${XP_DAILY_CAP} XP hoje` : `0 XP hoje · teto ${XP_DAILY_CAP}`
                }`,
            ),
        );
    if (showNextStep) {
        embed.addFields({
            name: "Próximo passo",
            value: "Use `/clube assumir` para entrar em um clube disponível ou peça um convite a um dono. Os jogos oficiais são agendados pela staff; quando houver um jogo aberto, use `/partida iniciar`.",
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
    const options = (Object.keys(RP_ATTR_LABEL) as RpAttr[])
        .filter((attr) => dice[attr] < DIE_MAX_TRAINED)
        .map((attr) => ({
            label: `${attrIndex(attr)}. ${RP_ATTR_LABEL[attr]}`.slice(0, 100),
            value: attr,
            description: (parseTrained(sheet.trained).includes(attr) ? `d${dice[attr]} · T` : `d${dice[attr]}`).slice(0, 100),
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
    showNextStep = false,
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
        embeds: [sheetEmbed(client, user, sheet, page, showNextStep)],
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

export function sheetHubEmbed(hasSheet: boolean, needsSetup = false, sheet?: dreemyrp_sheets | null): EmbedBuilder {
    const onboarding = !hasSheet || needsSetup;
    const setupAction = needsSetup ? "Configurar ficha" : "Criar ficha";
    const setupInstruction = needsSetup
        ? `Seu progresso foi resetado. Escolha **${setupAction}** no menu para configurar sua ficha novamente.`
        : `Para começar, escolha **${setupAction}** no menu abaixo.`;
    const look = !onboarding && sheet ? parseSheetLook(sheet) : null;
    const commandGuide = [
        "*_𑄻𑄾ˋ﹒⌛ ੭   . Comandos - Ficha. 𑈔︐ര ᰍ_*",
        "> 📘 Lista de comandos para jogadores registrados",
        "> ㅤㅤ⎯ㅤ'ㅤ︵ׅㅤ͝ ⏝ ׅ𖥔ㅤ'ㅤ⚽️ㅤ'ㅤ𖥔 ׅ⏝ ͝ ׅ︵ㅤ'ㅤ⎯",
        "> ㅤㅤㅤ凌﹒›  `/ficha` — abrir o menu para visualizar, treinar ou redistribuir sua ficha.",
        "> ㅤㅤㅤ凌﹒›  `/clube assumir nome:<clube>` — assumir um clube disponível da Série A.",
        "> ㅤㅤㅤ凌﹒›  `/clube ver` — consultar seu clube e seus membros.",
        "> ㅤㅤㅤ凌﹒›  `/amistoso desafiado:@jogador constante:0–5` — desafiar alguém para um amistoso.",
        "> ㅤㅤㅤ凌﹒›  `/partida iniciar` — iniciar uma partida oficial aberta (dono do clube).",
        "> ㅤㅤㅤ凌﹒›  `/partida status` — consultar o estado da partida ao vivo.",
        "> ㅤㅤㅤ凌﹒›  Durante a partida: `/passe`, `/dominar`, `/correr`, `/drible`, `/chute`, `/cabeceio`, `/goleiro`, `/bola-parada` e `/defender`.",
        "> ㅤㅤ⎯ㅤ'ㅤ︵ׅㅤ͝ ⏝ ׅ𖥔ㅤ'ㅤ⚽️ㅤ'ㅤ𖥔 ׅ⏝ ͝ ׅ︵ㅤ'ㅤ⎯",
    ].join("\n");
    const embed = new EmbedBuilder()
        .setTitle(onboarding ? "›ㆍ◟⚽ㆍ𝚂eja bem-vindo ao nosso 𝚂ervidor!ㆍ◜" : "𑄻𑄾ˋ﹒⌛ ੭  Comandos - Ficha. 𑈔︐ര ᰍ")
        .setColor(onboarding ? FICHA_WELCOME_COLOR : (look?.embedColor ?? COLORS.win))
        .setDescription(
            onboarding
                ? `> _・╰─► ⊹₊ \`⚽\`˚‧ No RP, você cria um jogador de futebol, escolhe posição e habilidade, evolui seus atributos com treinos e participa de partidas narradas com outros membros._\n\n> _・╰─► ⊹₊ \`⚽\`˚‧ ${setupInstruction} Depois, selecione sua posição e habilidade. Com a ficha pronta, use \`/clube assumir\` para entrar em um clube ou peça um convite ao dono. Os jogos oficiais são agendados pela staff; quando houver uma partida aberta, o dono do clube pode iniciar com \`/partida iniciar\`._`
                : `${commandGuide}\n\n> 📖 Selecione uma opção no menu abaixo para abrir sua ficha, treinar ou redistribuir seus atributos.`,
        );
    if (onboarding) embed.setImage(`attachment://${FICHA_WELCOME_FILE}`);
    else embed.setImage(look?.bannerUrl ?? `attachment://${FICHA_BANNER_FILE}`);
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
