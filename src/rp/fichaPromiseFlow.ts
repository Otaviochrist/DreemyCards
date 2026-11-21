import {
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    StringSelectMenuBuilder,
    type ButtonInteraction,
    type ModalMessageModalSubmitInteraction,
    type StringSelectMenuInteraction,
} from "discord.js";
import { randomUUID } from "node:crypto";
import { sheetNationality } from "../config/nationalities";
import { RP_ATTR_LABEL, SELECTABLE_RP_ATTRS } from "../config/rp";
import { availableNationalityPayload, createNationalSheet, NationalityError } from "./nationality";
import { ROLES_PENDING, syncPlayerRoles } from "./playerRoles";
import { allocatePromise, getOrCreatePromiseRoll, isPromiseRoll, PromiseAllocationRequired } from "./promise";
import { respecSheet } from "./sheetService";
import { confirmRow, creationRollPayload } from "./sheetUi";
import { getSheet, initialSheetProgress } from "./store";
import type { FichaSession } from "./fichaSession";

const ROLL_PROMPT =
    "> *Role um d12 para descobrir se seu jogador é **Promessa**. Com **11 ou 12**, você ganha três faces extras e paga **4 XP** nas três próximas melhorias.*";

function promiseWon(session: FichaSession, roll: number | null) {
    return creationRollPayload(
        "promise",
        `> *Você tirou **${roll}** no d12 e ganhou **Promessa**! Distribua as três faces entre seus atributos treináveis.*`,
        [confirmRow(session.allocationId, session.ids.respecCancel, "Distribuir faces")],
    );
}

async function showFintas(
    session: FichaSession,
    source: ButtonInteraction | ModalMessageModalSubmitInteraction,
    skill: string,
    result: string,
    faces?: string[],
) {
    session.state.creationRoll = { stage: "fintas", skill, faces };
    await source.editReply(
        creationRollPayload(
            "fintas",
            `${result}

> *Role um d12 para descobrir quantas estrelas de fintas seu jogador terá.*
> **1–4:** 2★ · **5–8:** 3★ · **9–11:** 4★ · **12:** 5★`,
            [confirmRow(session.fintasId, session.ids.respecCancel, "Roletar")],
        ),
    );
}

/** Grava a ficha (e a Promessa, se houver) e mostra o resultado; os efeitos no Discord vêm depois do commit. */
async function finishCreation(
    session: FichaSession,
    source: StringSelectMenuInteraction | ModalMessageModalSubmitInteraction | ButtonInteraction,
    skill: string,
    faces?: string[],
) {
    const { client, interaction, state } = session;
    if (!state.pendingPosition || !state.pendingName || !state.pendingGender || (state.needsNationality && !state.pendingCountry)) {
        await source.followUp({ content: "Escolhe a posição de novo em `/ficha`.", flags: MessageFlags.Ephemeral });
        return;
    }
    try {
        const result = await createNationalSheet(client.prisma, interaction.guild, state.pendingCountry, {
            discordId: interaction.user.id,
            name: state.pendingName,
            gender: state.pendingGender,
            position: state.pendingPosition,
            skillId: skill,
            promiseFaces: faces,
        });
        const rolesSynced = await syncPlayerRoles(client, interaction.guildId, interaction.user.id);
        state.creationRoll = undefined;
        if (source.isButton() && source.customId === session.fintasId && result.fintasRoll !== null) {
            await source.editReply(
                creationRollPayload(
                    "fintas",
                    `> *Você tirou **${result.fintasRoll}** no d12 e ficou com **${result.sheet.fintas}★ de fintas**.*`,
                    [confirmRow(session.finishId, session.ids.respecCancel, "Ver ficha")],
                ),
            );
        } else {
            state.leftHub = true;
            await session.replySheet(source, true);
        }
        if (!rolesSynced) await source.followUp({ content: ROLES_PENDING, flags: MessageFlags.Ephemeral });
        if (result.rolePending)
            await source.followUp({
                content:
                    "Sua ficha e nacionalidade foram salvas, mas o cargo ficou pendente. O bot vai tentar entregar de novo sozinho nos próximos minutos. Se o cargo não aparecer, procure a staff para conferir as permissões e a posição dos cargos do bot.",
                flags: MessageFlags.Ephemeral,
            });
    } catch (error) {
        if (error instanceof PromiseAllocationRequired) {
            state.allocation = { kind: "create", skill };
            await source.editReply(promiseWon(session, error.roll));
            return;
        }
        if (!(error instanceof NationalityError)) throw error;
        await source.followUp({ content: error.message, flags: MessageFlags.Ephemeral });
        if (
            error.chooseAgain &&
            interaction.guild &&
            state.needsNationality &&
            !sheetNationality((await getSheet(client, interaction.user.id))?.stats)
        ) {
            state.creationRoll = undefined;
            state.pendingCountry = null;
            state.pendingPosition = null;
            await source.editReply({
                content: "",
                ...(await availableNationalityPayload(interaction.guild, interaction.user.id, session.nationalityIds)),
            });
        }
    }
}

export async function onSkillSelect(session: FichaSession, select: StringSelectMenuInteraction) {
    const { client, interaction, state } = session;
    await select.deferUpdate();
    if (!state.pendingPosition || !state.pendingName || !state.pendingGender || (state.needsNationality && !state.pendingCountry)) return;
    const skill = select.values[0];
    if (await getSheet(client, interaction.user.id)) {
        await finishCreation(session, select, skill);
        return;
    }
    state.creationRoll = { stage: "promise", skill };
    await select.editReply(creationRollPayload("promise", ROLL_PROMPT, [confirmRow(session.promiseId, session.ids.respecCancel, "Roletar")]));
}

export async function onPromiseRoll(session: FichaSession, button: ButtonInteraction) {
    const { client, interaction, state } = session;
    if (state.creationRoll?.stage !== "promise") return;
    const { skill } = state.creationRoll;
    const account = await getOrCreatePromiseRoll(client.prisma, interaction.user.id);
    if (!account.used && isPromiseRoll(account.roll)) {
        state.creationRoll = undefined;
        state.allocation = { kind: "create", skill };
        await button.editReply(promiseWon(session, account.roll));
        return;
    }
    const result = account.used
        ? "> *Seu personagem já usou o sorteio de Promessa.*"
        : `> *Você tirou **${account.roll}** no d12. Seu jogador não ganhou Promessa.*`;
    await showFintas(session, button, skill, result);
}

export async function onFintasRoll(session: FichaSession, button: ButtonInteraction) {
    const roll = session.state.creationRoll;
    if (roll?.stage !== "fintas") return;
    await finishCreation(session, button, roll.skill, roll.faces);
}

/** Botão "Distribuir faces": modal com 3 faces, para a Promessa recém-sorteada ou para redistribuir. */
export async function onAllocationButton(session: FichaSession, button: ButtonInteraction) {
    const { client, interaction, state } = session;
    const request = state.allocation;
    if (!request || state.leftHub) {
        await button.deferUpdate();
        return;
    }
    const modalId = randomUUID();
    await button.showModal(
        new ModalBuilder()
            .setCustomId(modalId)
            .setTitle("Faces de Promessa")
            .addLabelComponents(
                [0, 1, 2].map((index) =>
                    new LabelBuilder().setLabel(`Face ${index + 1}`).setStringSelectMenuComponent(
                        new StringSelectMenuBuilder()
                            .setCustomId(`face${index}`)
                            .setRequired(true)
                            .addOptions(
                                SELECTABLE_RP_ATTRS.map((attr) => ({
                                    label: RP_ATTR_LABEL[attr],
                                    value: attr,
                                    default: request.kind === "respec" && request.faces[index] === attr,
                                })),
                            ),
                    ),
                ),
            ),
    );
    const submitted = await button
        .awaitModalSubmit({
            time: 60_000,
            filter: (modal) => modal.customId === modalId && modal.user.id === interaction.user.id,
        })
        .catch(() => null);
    if (!submitted?.isFromMessage()) return;
    await submitted.deferUpdate();
    if (state.leftHub || state.allocation !== request) return;
    const faces = [0, 1, 2].map((index) => submitted.fields.getStringSelectValues(`face${index}`)[0] ?? "");
    if (request.kind === "create") {
        if (!state.pendingPosition) return;
        const error = allocatePromise(initialSheetProgress(state.pendingPosition), faces);
        if (error) {
            await submitted.followUp({ content: error, flags: MessageFlags.Ephemeral });
            return;
        }
        state.allocation = undefined;
        await showFintas(session, submitted, request.skill, "> *Você ganhou **Promessa** e escolheu onde distribuir as três faces.*", faces);
        return;
    }
    const result = await respecSheet(client.prisma, interaction.user.id, faces, request.sheetId);
    if (!result.ok) {
        await submitted.followUp({ content: result.cause, flags: MessageFlags.Ephemeral });
        return;
    }
    state.leftHub = true;
    await session.replySheet(submitted);
}
