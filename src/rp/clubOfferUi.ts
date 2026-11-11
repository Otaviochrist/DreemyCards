import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    LabelBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ModalSubmitInteraction,
} from "discord.js";
import { isRecord } from "../functions/jsonGuards";
import { CONTRACT_SALARY_MAX, validateContractTerms } from "../economy/contractTerms";
import { clubBannerFor, clubCrestFor } from "../ui/clubBanner";
import { COLORS, formatMoney } from "../ui/theme";

export const CLUB_OFFER_PREFIX = "clube:contrato:";

export function offerResponseRow(offerId: string, revision: number) {
    const prefix = `${CLUB_OFFER_PREFIX}${offerId}:${revision}`;
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`${prefix}:accept`).setLabel("Aceitar").setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`${prefix}:counter`).setLabel("Negociar").setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`${prefix}:reject`).setLabel("Recusar ou cancelar").setStyle(ButtonStyle.Danger),
    );
}

export function contractTermFields(salary?: bigint, shirt?: number) {
    const salaryInput = new TextInputBuilder().setCustomId("salario").setStyle(TextInputStyle.Short).setMaxLength(5).setRequired(true);
    const shirtInput = new TextInputBuilder().setCustomId("camisa").setStyle(TextInputStyle.Short).setMaxLength(2).setRequired(true);
    if (salary !== undefined) salaryInput.setValue(salary.toString());
    if (shirt !== undefined) shirtInput.setValue(String(shirt));
    return [
        new LabelBuilder()
            .setLabel("Salário semanal em reais")
            .setDescription(`Valor inteiro entre R$ 0 e ${formatMoney(CONTRACT_SALARY_MAX)}.`)
            .setTextInputComponent(salaryInput),
        new LabelBuilder().setLabel("Número da camisa").setDescription("Escolha de 1 a 99.").setTextInputComponent(shirtInput),
    ];
}

export function readContractTerms(interaction: ModalSubmitInteraction) {
    const salaryText = interaction.fields.getTextInputValue("salario").trim();
    const shirtText = interaction.fields.getTextInputValue("camisa").trim();
    if (!/^\d{1,5}$/.test(salaryText) || !/^\d{1,2}$/.test(shirtText))
        throw new Error("Use números inteiros para preencher o salário e a camisa.");
    const salary = BigInt(salaryText);
    const shirtNumber = Number(shirtText);
    validateContractTerms(salary, shirtNumber);
    return { salary, shirtNumber };
}

type ContractNotice = {
    offerId: string;
    revision: number;
    stage: "offered" | "countered" | "accepted";
    clubName: string;
    playerId: string;
    salary: bigint;
    shirtNumber: number;
    expiresAt: Date;
    validUntil: Date | null;
};

export function readContractNotice(value: unknown): ContractNotice | null {
    if (
        !isRecord(value) ||
        value.type !== "club-contract" ||
        (value.stage !== "offered" && value.stage !== "countered" && value.stage !== "accepted") ||
        typeof value.offerId !== "string" ||
        typeof value.revision !== "number" ||
        typeof value.clubName !== "string" ||
        typeof value.playerId !== "string" ||
        typeof value.salary !== "string" ||
        !/^\d+$/.test(value.salary) ||
        typeof value.shirtNumber !== "number" ||
        typeof value.expiresAt !== "string"
    )
        return null;
    const expiresAt = new Date(value.expiresAt);
    const validUntil = typeof value.validUntil === "string" ? new Date(value.validUntil) : null;
    if (!Number.isFinite(expiresAt.getTime()) || (validUntil && !Number.isFinite(validUntil.getTime()))) return null;
    return {
        offerId: value.offerId,
        revision: value.revision,
        stage: value.stage,
        clubName: value.clubName,
        playerId: value.playerId,
        salary: BigInt(value.salary),
        shirtNumber: value.shirtNumber,
        expiresAt,
        validUntil,
    };
}

export function contractCard(
    title: string,
    clubName: string,
    playerId: string,
    salary: bigint,
    shirtNumber: number,
    validUntil?: Date | null,
    deadline?: Date,
) {
    const hero = clubBannerFor(clubName);
    const crest = clubCrestFor(clubName);
    const terms = [
        `Jogador · <@${playerId}>`,
        `Salário semanal · ${formatMoney(salary)}`,
        `Camisa · ${shirtNumber}`,
        "Duração · 1 ano",
        ...(validUntil ? [`Vencimento · <t:${Math.floor(validUntil.getTime() / 1000)}:D>`] : []),
    ];
    const description = [
        `*${clubName} - ${title}*`,
        "",
        ...terms.map((term) => `> *${term}*`),
        ...(deadline ? ["", `*Proposta válida até <t:${Math.floor(deadline.getTime() / 1000)}:f>.*`] : []),
    ].join("\n");
    const embed = new EmbedBuilder().setColor(hero?.color ?? COLORS.brand).setDescription(description);
    if (hero) embed.setImage(hero.url);
    if (crest) embed.setThumbnail(crest.url);
    return {
        embeds: [embed],
        files: [...(hero ? [hero.file] : []), ...(crest ? [crest.file] : [])],
    };
}

export function contractNoticePayload(notice: ContractNotice, interactive: boolean) {
    const title = { offered: "Proposta recebida", countered: "Contraproposta recebida", accepted: "Contrato confirmado" }[notice.stage];
    return {
        ...contractCard(
            title,
            notice.clubName,
            notice.playerId,
            notice.salary,
            notice.shirtNumber,
            notice.validUntil,
            interactive ? notice.expiresAt : undefined,
        ),
        components: interactive ? [offerResponseRow(notice.offerId, notice.revision)] : [],
    };
}
