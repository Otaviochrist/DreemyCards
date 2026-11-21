import { randomUUID } from "node:crypto";
import {
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ButtonInteraction,
    type StringSelectMenuInteraction,
} from "discord.js";
import { NATIONALITIES, nationalityByCode, sheetNationality, type Nationality } from "../config/nationalities";
import { RP_POSITIONS } from "../config/rp";
import { ROLES_PENDING, syncPlayerRoles } from "./playerRoles";
import { availableNationalityPayload, nationalityPayload } from "./nationality";
import { createInfluencer } from "./influencerService";
import { parseProfession } from "./profession";
import { influencerHubPayload, professionPayload } from "./professionUi";
import { normalizePlayerName, parsePlayerGender, sheetPlayerGender, sheetPlayerName } from "./sheetIdentity";
import {
    createSkillSelect,
    createSkillStepEmbed,
    fichaSkillsAttachment,
    positionPreviewBanner,
    positionPreviewButtons,
    positionPreviewEmbed,
} from "./sheetUi";
import { getSheet } from "./store";
import type { FichaSession } from "./fichaSession";

type Editable = { editReply: (data: object) => Promise<unknown> };

/** Edita a mensagem para mostrar a posição de `state.positionIndex`; o chamador já atualizou `pendingPosition`. */
function positionStep(session: FichaSession) {
    const { ids, state } = session;
    const position = state.pendingPosition ?? RP_POSITIONS[state.positionIndex];
    return {
        embeds: [positionPreviewEmbed(position, state.positionIndex)],
        components: [positionPreviewButtons(ids.positionPrevious, ids.positionConfirm, ids.positionNext, state.positionIndex)],
        files: [positionPreviewBanner(position)],
        attachments: [],
    };
}

function startPositions(session: FichaSession) {
    session.state.positionIndex = 0;
    session.state.pendingPosition = RP_POSITIONS[0];
    return positionStep(session);
}

/** Passo seguinte à profissão (ou ao modal, para quem reconfigura a ficha): nacionalidade e depois posição. */
export async function continueCreation(session: FichaSession, source: Editable, existingStats?: unknown) {
    const { interaction, state } = session;
    const guild = interaction.guild;
    const roles = guild ? await guild.roles.fetch() : null;
    state.needsNationality = Boolean(roles && NATIONALITIES.some((country) => roles.has(country.roleId)));
    if (state.pendingProfession === "influencer") {
        // Influencer não ocupa vaga: todas as seleções do servidor ficam disponíveis, sem consulta de lotação.
        const all = NATIONALITIES.filter((country) => roles?.has(country.roleId));
        await source.editReply({ content: "", ...nationalityPayload(session.nationalityIds, all) });
        return;
    }
    state.pendingCountry = sheetNationality(existingStats) ?? null;
    if (guild && state.needsNationality && !state.pendingCountry) {
        state.pendingPosition = null;
        await source.editReply(await availableNationalityPayload(guild, interaction.user.id, session.nationalityIds));
        return;
    }
    await source.editReply(startPositions(session));
}

async function finishInfluencer(session: FichaSession, source: StringSelectMenuInteraction, country: Nationality) {
    const { client, interaction, state, ids } = session;
    if (!state.pendingName || !state.pendingGender) return;
    const result = await createInfluencer(client.prisma, {
        discordId: interaction.user.id,
        guildId: interaction.guildId,
        name: state.pendingName,
        gender: state.pendingGender,
        nationality: country.code,
    });
    if (!result.ok) {
        await source.followUp({ content: result.cause, flags: MessageFlags.Ephemeral });
        return;
    }
    state.pendingProfession = null;
    await source.editReply(influencerHubPayload(ids.hubId, result.data));
    if (!(await syncPlayerRoles(client, interaction.guildId, interaction.user.id)))
        await source.followUp({ content: ROLES_PENDING, flags: MessageFlags.Ephemeral });
}

export async function onNationalitySelect(session: FichaSession, select: StringSelectMenuInteraction) {
    const { state } = session;
    await select.deferUpdate();
    const country = nationalityByCode(select.values[0]);
    if (state.pendingProfession === "influencer") {
        if (state.pendingName && country) await finishInfluencer(session, select, country);
        return;
    }
    if (!state.needsNationality || !state.pendingName || !country) return;
    state.pendingCountry = country;
    await select.editReply(startPositions(session));
}

export async function onProfessionSelect(session: FichaSession, select: StringSelectMenuInteraction) {
    const { state } = session;
    await select.deferUpdate();
    const profession = parseProfession(select.values[0]);
    if (!state.pendingName || !state.pendingGender || !profession) return;
    state.pendingProfession = profession;
    await continueCreation(session, select);
}

/** Modal de nome e gênero; depois dele vem a aba Profissão (cadastro novo) ou direto a nacionalidade (ficha resetada). */
export async function openCreateModal(session: FichaSession, select: StringSelectMenuInteraction) {
    const { client, interaction, state } = session;
    const modalId = randomUUID();
    const existing = await getSheet(client, interaction.user.id);
    const input = new TextInputBuilder()
        .setCustomId("playerName")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMinLength(2)
        .setMaxLength(40)
        .setPlaceholder("Como seu jogador será chamado?");
    const previousName = sheetPlayerName(existing?.stats);
    if (previousName) input.setValue(previousName);
    const previousGender = sheetPlayerGender(existing?.stats);
    await select.showModal(
        new ModalBuilder()
            .setCustomId(modalId)
            .setTitle("Criar ficha")
            .addLabelComponents(
                new LabelBuilder().setLabel("Nome do personagem").setTextInputComponent(input),
                new LabelBuilder().setLabel("Seu personagem é").setStringSelectMenuComponent(
                    new StringSelectMenuBuilder()
                        .setCustomId("playerGender")
                        .setPlaceholder("Escolha uma opção")
                        .setRequired(true)
                        .addOptions(
                            { label: "Homem", value: "homem", default: previousGender === "homem" },
                            { label: "Mulher", value: "mulher", default: previousGender === "mulher" },
                        ),
                ),
            ),
    );
    const submitted = await select
        .awaitModalSubmit({
            time: 60_000,
            filter: (modal) => modal.customId === modalId && modal.user.id === interaction.user.id,
        })
        .catch(() => null);
    if (!submitted) return;
    const name = normalizePlayerName(submitted.fields.getTextInputValue("playerName"));
    if (!name) {
        await submitted.reply({ content: "Use um nome de 2 a 40 caracteres.", flags: MessageFlags.Ephemeral });
        return;
    }
    const gender = parsePlayerGender(submitted.fields.getStringSelectValues("playerGender")[0]);
    if (!gender) {
        await submitted.reply({ content: "Escolha Homem ou Mulher para o seu personagem.", flags: MessageFlags.Ephemeral });
        return;
    }
    state.pendingName = name;
    state.pendingGender = gender;
    await submitted.deferUpdate();
    if (!existing) {
        // Cadastro novo escolhe a profissão; quem reconfigura uma ficha resetada já é Jogador.
        await submitted.editReply(professionPayload(session.professionId));
        return;
    }
    state.pendingProfession = "jogador";
    await continueCreation(session, submitted, existing.stats);
}

/** Botões ◀ e ▶ do preview de posição. */
export async function onPositionStep(session: FichaSession, button: ButtonInteraction) {
    const { state, ids } = session;
    const direction = button.customId === ids.positionPrevious ? -1 : 1;
    state.positionIndex = Math.max(0, Math.min(RP_POSITIONS.length - 1, state.positionIndex + direction));
    state.pendingPosition = RP_POSITIONS[state.positionIndex];
    await button.editReply(positionStep(session));
}

export async function onPositionConfirm(session: FichaSession, button: ButtonInteraction) {
    if (!session.state.pendingPosition) return;
    await button.editReply({
        embeds: [createSkillStepEmbed()],
        components: [createSkillSelect(session.ids.skillId)],
        files: [fichaSkillsAttachment()],
        attachments: [],
    });
}
