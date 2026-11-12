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
import { CONTRACT_SALARY_MAX, TRANSFER_FEE_MAX, validateContractTerms, type MarketKind, type MarketTerms } from "../economy/contractTerms";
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

export function marketKind(value: unknown): MarketKind {
    return value === "transfer" || value === "loan" || value === "release" ? value : "contract";
}

export function contractTermFields(kind: MarketKind = "contract", current?: Partial<MarketTerms>) {
    const field = (id: string, label: string, maxLength: number, value?: number | bigint | null, required = true) => {
        const input = new TextInputBuilder().setCustomId(id).setStyle(TextInputStyle.Short).setMaxLength(maxLength).setRequired(required);
        if (value != null) input.setValue(String(value));
        return new LabelBuilder().setLabel(label).setTextInputComponent(input);
    };
    const shirt = field("camisa", "Camisa (1 a 99)", 2, current?.shirtNumber);
    const fee = field("taxa", "Taxa em reais (0 se não houver)", 8, current?.fee ?? 0n);
    if (kind === "loan")
        return [
            shirt,
            fee,
            field("meses", "Prazo em meses (1 a 6)", 1, current?.loanMonths),
            field("parcela", "% do salário pago pelo destino (0 a 100)", 3, current?.borrowerShare),
        ];
    return [
        field("salario", `Salário semanal em reais (até ${formatMoney(CONTRACT_SALARY_MAX)})`, 5, current?.salary),
        shirt,
        field("multa", "Multa rescisória em reais (opcional)", 8, current?.releaseClause, false),
        ...(kind === "transfer" ? [fee] : []),
    ];
}

export function readContractTerms(interaction: ModalSubmitInteraction, kind: MarketKind = "contract"): MarketTerms {
    const read = (id: string, max: number, optional = false): string | null => {
        const text = interaction.fields.getTextInputValue(id).trim();
        if (!text && optional) return null;
        if (!/^\d+$/.test(text) || text.length > max) throw new Error("Use números inteiros para preencher os termos.");
        return text;
    };
    const shirtNumber = Number(read("camisa", 2));
    const salary = kind === "loan" ? 0n : BigInt(read("salario", 5)!);
    const clause = kind === "loan" ? null : read("multa", 8, true);
    const releaseClause = clause === null ? null : BigInt(clause);
    validateContractTerms(salary, shirtNumber, releaseClause);
    if (kind === "loan" || kind === "transfer") {
        const fee = BigInt(read("taxa", 8)!);
        if (fee > TRANSFER_FEE_MAX) throw new Error("Taxa acima do máximo permitido.");
        if (kind === "loan") {
            const loanMonths = Number(read("meses", 1));
            const borrowerShare = Number(read("parcela", 3));
            if (loanMonths < 1 || loanMonths > 6 || borrowerShare > 100)
                throw new Error("Informe de 1 a 6 meses e uma parcela entre 0% e 100%.");
            return { salary, shirtNumber, fee, loanMonths, borrowerShare };
        }
        return { salary, shirtNumber, fee, releaseClause };
    }
    return { salary, shirtNumber, releaseClause };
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
    kind: MarketKind;
    fee: bigint;
    releaseClause: bigint | null;
    loanMonths?: number;
    borrowerShare?: number;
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
        kind: marketKind(value.kind),
        fee: typeof value.fee === "string" && /^\d+$/.test(value.fee) ? BigInt(value.fee) : 0n,
        releaseClause: typeof value.releaseClause === "string" && /^\d+$/.test(value.releaseClause) ? BigInt(value.releaseClause) : null,
        loanMonths: typeof value.loanMonths === "number" ? value.loanMonths : undefined,
        borrowerShare: typeof value.borrowerShare === "number" ? value.borrowerShare : undefined,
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
    market?: Partial<MarketTerms> & { kind: MarketKind },
) {
    const hero = clubBannerFor(clubName);
    const crest = clubCrestFor(clubName);
    const terms = [
        `Jogador · <@${playerId}>`,
        `Salário semanal · ${formatMoney(salary)}`,
        `Camisa · ${shirtNumber}`,
        market?.kind === "loan" ? `Duração · ${market.loanMonths} mês(es)` : "Duração · 1 ano",
        ...(market?.kind === "loan" && market.borrowerShare !== undefined
            ? [`Divisão do salário · destino ${market.borrowerShare}% · origem ${100 - market.borrowerShare}%`]
            : []),
        ...(market?.fee !== undefined && market.kind !== "contract"
            ? [`${market.kind === "release" ? "Multa do contrato de origem" : "Taxa"} · ${formatMoney(market.fee)}`]
            : []),
        ...(market?.releaseClause ? [`Multa do novo contrato · ${formatMoney(market.releaseClause)}`] : []),
        ...(validUntil
            ? [`${market?.kind === "loan" ? "Retorno previsto" : "Vencimento"} · <t:${Math.floor(validUntil.getTime() / 1000)}:D>`]
            : []),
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
            notice.kind === "loan" && notice.stage === "accepted" ? "Empréstimo confirmado" : title,
            notice.clubName,
            notice.playerId,
            notice.salary,
            notice.shirtNumber,
            notice.validUntil,
            interactive ? notice.expiresAt : undefined,
            notice,
        ),
        components: interactive ? [offerResponseRow(notice.offerId, notice.revision)] : [],
    };
}
