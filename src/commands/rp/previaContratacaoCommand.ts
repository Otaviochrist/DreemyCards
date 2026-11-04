import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    EmbedBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ButtonInteraction,
    type ChatInputCommandInteraction,
    type Message,
} from "discord.js";
import type DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { clubBannerFor, clubCrestFor } from "../../ui/clubBanner";
import { formatMoney } from "../../ui/theme";

const CLUB = "Fluminense";
const PLAYER = "Gabriel Nunes";
const TIMEOUT = 120_000;
const WEEKLY_AVAILABLE = 12_500n;
const TRANSFER_BALANCE = 750_000n;
const DEMO_TERMS = { salary: 2500n, shirt: 18, clause: null as bigint | null };
type Terms = typeof DEMO_TERMS;

export default class extends Command {
    constructor() {
        super("previa-contratacao", "Simule uma contratação pelo ponto de vista do clube e do jogador.");
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(_client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const hero = clubBannerFor(CLUB);
        const emoji = interaction.guild?.emojis.cache.find(({ name, available }) => {
            const key = name?.toLowerCase().replace(/[^a-z]/g, "");
            return available !== false && (key === "flu" || key?.includes("fluminense"));
        });
        const crest = emoji ? null : clubCrestFor(CLUB);
        const id = `hire-preview:${interaction.id}`;
        const button = (action: string, label: string, style = ButtonStyle.Secondary) =>
            new ButtonBuilder().setCustomId(`${id}:${action}`).setLabel(label).setStyle(style);
        const embed = (title: string, lines: string[]) => {
            const heading = `*${CLUB}${emoji ? ` ${emoji}` : ""} - ${title}*`;
            const quote = lines.map((line) => (line ? `> *${line}*` : "> \u200b")).join("\n");
            const view = new EmbedBuilder()
                .setColor(hero?.color ?? 0x005d38)
                .setDescription(`${heading}\n\n${quote}`)
                .setFooter({ text: "Prévia · Dados fictícios" });
            if (hero) view.setImage(hero.url);
            if (crest) view.setThumbnail(crest.url);
            return view;
        };
        const start = embed("Contratar jogador", [
            PLAYER,
            "Jogador sem clube. Preencha os termos para preparar a proposta.",
            "",
            `Verba salarial disponível · ${formatMoney(WEEKLY_AVAILABLE)} por semana`,
            `Saldo para transferências · ${formatMoney(TRANSFER_BALANCE)}`,
        ]);
        const files = [...(hero ? [hero.file] : []), ...(crest ? [crest.file] : [])];
        const initial = await interaction.reply({
            embeds: [start],
            files,
            components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("open", "Preencher proposta", ButtonStyle.Primary))],
            flags: MessageFlags.Ephemeral,
            withResponse: true,
        });
        const message = initial.resource?.message;
        if (!message) return;
        const wait = (target: Message, actions: string[]) =>
            target
                .awaitMessageComponent({
                    componentType: ComponentType.Button,
                    time: TIMEOUT,
                    filter: (click) =>
                        click.user.id === interaction.user.id && actions.some((action) => click.customId === `${id}:${action}`),
                })
                .catch(() => null);
        const expire = () => interaction.editReply({ components: [] }).catch(() => undefined);
        const field = (key: string, label: string, value: string, required = true) => {
            const input = new TextInputBuilder().setCustomId(key).setStyle(TextInputStyle.Short).setRequired(required).setMaxLength(12);
            if (value) input.setValue(value);
            return new LabelBuilder().setLabel(label).setTextInputComponent(input);
        };
        const contract = (title: string, description: string, terms: Terms, original?: Terms) =>
            embed(title, [
                PLAYER,
                description,
                "",
                ...(original
                    ? [
                          `Proposta original · ${formatMoney(original.salary)}/semana · Camisa ${original.shirt} · ${original.clause === null ? "Sem multa" : `Multa de ${formatMoney(original.clause)}`}`,
                          "",
                          "Novos termos",
                      ]
                    : []),
                `Salário semanal · ${formatMoney(terms.salary)}`,
                "Duração · 1 ano",
                `Camisa · ${terms.shirt}`,
                `Multa rescisória · ${terms.clause === null ? "Sem multa" : formatMoney(terms.clause)}`,
            ]);

        const readTerms = async (click: ButtonInteraction, defaults: Terms, counter = false) => {
            const modalId = `${id}:${counter ? "counter" : "offer"}:form`;
            const modal = new ModalBuilder().setCustomId(modalId).setTitle(counter ? "Fazer contraproposta" : "Proposta de contratação");
            if (!counter) {
                modal.addLabelComponents(
                    new LabelBuilder()
                        .setLabel("Jogador sem clube")
                        .setStringSelectMenuComponent(
                            new StringSelectMenuBuilder()
                                .setCustomId("player")
                                .setRequired(true)
                                .addOptions({ label: PLAYER, value: "sample", default: true }),
                        ),
                );
            }
            await click.showModal(
                modal.addLabelComponents(
                    field("salary", "Salário semanal em reais", String(defaults.salary)),
                    field("shirt", "Número da camisa", String(defaults.shirt)),
                    field("clause", "Multa rescisória em reais", defaults.clause?.toString() ?? "", false),
                ),
            );
            const submitted = await click
                .awaitModalSubmit({
                    time: TIMEOUT,
                    filter: (candidate) => candidate.customId === modalId && candidate.user.id === interaction.user.id,
                })
                .catch(() => null);
            if (!submitted?.isFromMessage()) return null;
            const salary = submitted.fields.getTextInputValue("salary").trim();
            const shirt = submitted.fields.getTextInputValue("shirt").trim();
            const clause = submitted.fields.getTextInputValue("clause").trim();
            if (
                !/^\d{1,12}$/.test(salary) ||
                BigInt(salary) > WEEKLY_AVAILABLE ||
                !/^\d{1,2}$/.test(shirt) ||
                Number(shirt) < 1 ||
                (clause && !/^\d{1,12}$/.test(clause))
            ) {
                await submitted.reply({
                    content: `Informe um salário de até ${formatMoney(WEEKLY_AVAILABLE)} por semana, camisa de 1 a 99 e uma multa em reais inteiros ou em branco. Abra a prévia para tentar novamente.`,
                    flags: MessageFlags.Ephemeral,
                });
                return null;
            }
            return { submitted, terms: { salary: BigInt(salary), shirt: Number(shirt), clause: clause ? BigInt(clause) : null } };
        };

        const open = await wait(message, ["open"]);
        if (!open) return expire();
        const offer = await readTerms(open, DEMO_TERMS);
        if (!offer) return expire();
        await offer.submitted.update({
            embeds: [contract("Proposta pronta para envio", "O jogador terá 72 horas para responder.", offer.terms)],
            components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button("send", "Simular envio", ButtonStyle.Primary))],
        });
        const send = await wait(message, ["send"]);
        if (!send) return expire();
        await send.update({ content: "Prévia publicada neste canal.", embeds: [], attachments: [], components: [] });
        const publicMessage = await interaction.followUp({
            files,
            allowedMentions: { parse: [] },
            embeds: [contract("Proposta recebida", "Você tem 72 horas para aceitar, recusar ou negociar.", offer.terms)],
            components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    button("accept", "Aceitar", ButtonStyle.Primary),
                    button("negotiate", "Negociar", ButtonStyle.Secondary),
                    button("reject", "Recusar", ButtonStyle.Danger),
                ),
            ],
        });
        const expirePublic = () => publicMessage.edit({ components: [] }).catch(() => undefined);
        let answer = await wait(publicMessage, ["accept", "negotiate", "reject"]);
        if (!answer) return expirePublic();
        let terms = offer.terms;
        if (answer.customId === `${id}:negotiate`) {
            const counter = await readTerms(answer, terms, true);
            if (!counter) return expirePublic();
            await counter.submitted.update({
                embeds: [
                    contract(
                        "Contraproposta recebida",
                        "O jogador propôs novos termos. Você voltou à visão do clube.",
                        counter.terms,
                        terms,
                    ),
                ],
                components: [
                    new ActionRowBuilder<ButtonBuilder>().addComponents(
                        button("counter-accept", "Aceitar contraproposta", ButtonStyle.Primary),
                        button("counter-reject", "Recusar", ButtonStyle.Danger),
                    ),
                ],
            });
            terms = counter.terms;
            answer = await wait(publicMessage, ["counter-accept", "counter-reject"]);
            if (!answer) return expirePublic();
        }
        const accepted = answer.customId === `${id}:accept` || answer.customId === `${id}:counter-accept`;
        await answer.update({
            embeds: [
                accepted
                    ? contract(
                          "Contratação confirmada",
                          "O jogador agora faz parte do clube. O primeiro pagamento vence na próxima segunda-feira da temporada.",
                          terms,
                      )
                    : contract("Negociação encerrada", "O jogador continua sem clube. A negociação foi encerrada sem cobrança.", terms),
            ],
            components: [],
        });
    }
}
