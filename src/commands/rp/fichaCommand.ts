import { PLAYER_ROLE_GUILD } from "../../config/playerRoles";
import { queuePlayerRoles, ROLES_PENDING, syncPlayerRoles } from "../../rp/playerRoles";
import {
    ModalBuilder,
    LabelBuilder,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    ChatInputCommandInteraction,
    MessageFlags,
    type Message,
    type ButtonInteraction,
    type ModalMessageModalSubmitInteraction,
    type StringSelectMenuInteraction,
    type MessageComponentInteraction,
} from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectButtons, collectSelect, collectUserSelect } from "../../controllers/collectorController";
import { clubCrestFor } from "../../ui/clubBanner";
import { normalizePlayerName, parsePlayerGender, sheetPlayerGender, sheetPlayerName, type PlayerGender } from "../../rp/sheetIdentity";
import { NATIONALITIES, nationalityByCode, sheetNationality, type Nationality } from "../../config/nationalities";
import { availableNationalityPayload, createNationalSheet, nationalityMenuIds, NationalityError } from "../../rp/nationality";
import { playerCareer } from "../../competitions/career";
import { careerEmbed, careerNavigation, careerUserSelect, careerYears, type CareerPage } from "../../rp/careerUi";
import { RP_ATTR_LABEL, SELECTABLE_RP_ATTRS, RP_POSITIONS, type RpAttr, type RpPosition } from "../../config/rp";
import {
    FICHA_PAGE_COUNT,
    confirmRow,
    confirmThirdSlot,
    createSkillSelect,
    creationRollPayload,
    createSkillStepEmbed,
    fichaHubBannerAttachment,
    fichaResetBannerAttachment,
    fichaSkillsAttachment,
    fichaTrainingResultBannerAttachment,
    fichaWelcomeAttachment,
    positionPreviewButtons,
    positionPreviewBanner,
    positionPreviewEmbed,
    resetAttributeEmbed,
    sheetHubEmbed,
    sheetHubSelect,
    sheetPayload,
    thirdSlotEmbed,
    trainErrorEmbed,
    trainingResultEmbed,
    type FichaHubAction,
} from "../../rp/sheetUi";
import { applyTrainPoint, getSheet, initialSheetProgress, resolveTraining } from "../../rp/store";
import { allocatePromise, getOrCreatePromiseRoll, isPromiseRoll, PromiseAllocationRequired } from "../../rp/promise";
import { respecSheet } from "../../rp/sheetService";
import { parseProfession, type Profession } from "../../rp/profession";
import { closeInfluencer, createInfluencer, findInfluencer } from "../../rp/influencerService";
import { influencerClosedPayload, influencerCloseConfirmPayload, influencerHubPayload, professionPayload } from "../../rp/professionUi";
import { nationalityPayload } from "../../rp/nationality";
import type { InfluencerHubAction } from "../../rp/fichaHub";
import { replySceneError } from "../../ui/theme";

type SheetIds = {
    prev: string;
    next: string;
    select: string;
    confirm: string;
    cancel: string;
};

export default class extends Command {
    constructor() {
        super("ficha", "Ficha do RP Dreemy Champions.");
    }

    buildCommand() {
        this.guildOnly();
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const sheet = await getSheet(client, interaction.user.id);
        const influencer = sheet ? null : await findInfluencer(client.prisma, interaction.user.id);
        const hasSheet = Boolean(sheet);
        const needsSetup = Boolean(sheet && !sheet.skillId);
        const hubId = randomUUID();
        const skillId = randomUUID();
        const positionPrevious = randomUUID();
        const positionConfirm = randomUUID();
        const positionNext = randomUUID();
        const respecConfirm = randomUUID();
        const respecCancel = randomUUID();
        const needsWelcome = (!hasSheet && !influencer) || needsSetup;
        const body = influencer
            ? influencerHubPayload(hubId, influencer)
            : {
                  embeds: [sheetHubEmbed(hasSheet, needsSetup, sheet)],
                  components: [sheetHubSelect(hubId, hasSheet, needsSetup)],
                  files: needsWelcome ? [fichaWelcomeAttachment()] : [fichaHubBannerAttachment()],
              };
        const message =
            interaction.deferred || interaction.replied
                ? await interaction.editReply(body)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message;
        if (needsWelcome && interaction.guildId === PLAYER_ROLE_GUILD) {
            await queuePlayerRoles(client.prisma, interaction.guildId, interaction.user.id);
            if (!(await syncPlayerRoles(client, interaction.guildId, interaction.user.id)))
                await interaction.followUp({ content: ROLES_PENDING, flags: MessageFlags.Ephemeral });
        }
        if (!message) return;
        this.bindHub(client, interaction, message, {
            hubId,
            skillId,
            respecConfirm,
            respecCancel,
            positionPrevious,
            positionConfirm,
            positionNext,
        });
    }

    private bindHub(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction,
        message: Message,
        ids: {
            hubId: string;
            skillId: string;
            respecConfirm: string;
            respecCancel: string;
            positionPrevious: string;
            positionConfirm: string;
            positionNext: string;
        },
    ) {
        const nationalityIds = nationalityMenuIds();
        let pendingCountry: Nationality | null = null;
        let needsNationality = false;
        let pendingName: string | null = null;
        let pendingGender: PlayerGender | undefined;
        let pendingPosition: RpPosition | null = null;
        let positionIndex = 0;
        let leftHub = false;
        let pendingProfession: Profession | null = null;
        const professionId = randomUUID();
        const influencerCloseId = randomUUID();

        // Passo seguinte à profissão (ou ao modal, para quem reconfigura a ficha): nacionalidade e depois posição.
        const continueCreation = async (source: { editReply: (data: object) => Promise<unknown> }, existingStats?: unknown) => {
            const guild = interaction.guild;
            const roles = guild ? await guild.roles.fetch() : null;
            needsNationality = Boolean(roles && NATIONALITIES.some((country) => roles.has(country.roleId)));
            if (pendingProfession === "influencer") {
                // Influencer não ocupa vaga: todas as seleções do servidor ficam disponíveis, sem consulta de lotação.
                const all = NATIONALITIES.filter((country) => roles?.has(country.roleId));
                await source.editReply({ content: "", ...nationalityPayload(nationalityIds, all) });
                return;
            }
            pendingCountry = sheetNationality(existingStats) ?? null;
            if (guild && needsNationality && !pendingCountry) {
                pendingPosition = null;
                await source.editReply(await availableNationalityPayload(guild, interaction.user.id, nationalityIds));
                return;
            }
            positionIndex = 0;
            pendingPosition = RP_POSITIONS[positionIndex];
            await source.editReply({
                embeds: [positionPreviewEmbed(pendingPosition, positionIndex)],
                components: [positionPreviewButtons(ids.positionPrevious, ids.positionConfirm, ids.positionNext, positionIndex)],
                files: [positionPreviewBanner(pendingPosition)],
                attachments: [],
            });
        };

        const finishInfluencer = async (source: StringSelectMenuInteraction, country: Nationality) => {
            if (!pendingName || !pendingGender) return;
            const result = await createInfluencer(client.prisma, {
                discordId: interaction.user.id,
                guildId: interaction.guildId,
                name: pendingName,
                gender: pendingGender,
                nationality: country.code,
            });
            if (!result.ok) {
                await source.followUp({ content: result.cause, flags: MessageFlags.Ephemeral });
                return;
            }
            pendingProfession = null;
            await source.editReply(influencerHubPayload(ids.hubId, result.data));
            if (!(await syncPlayerRoles(client, interaction.guildId, interaction.user.id)))
                await source.followUp({ content: ROLES_PENDING, flags: MessageFlags.Ephemeral });
        };

        const allocationId = randomUUID();
        const promiseId = randomUUID();
        const fintasId = randomUUID();
        const finishId = randomUUID();
        let creationRoll: { stage: "promise" | "fintas"; skill: string; faces?: string[] } | undefined;

        const showFintas = async (
            source: ButtonInteraction | ModalMessageModalSubmitInteraction,
            skill: string,
            result: string,
            faces?: string[],
        ) => {
            creationRoll = { stage: "fintas", skill, faces };
            await source.editReply(
                creationRollPayload(
                    "fintas",
                    `${result}

> *Role um d12 para descobrir quantas estrelas de fintas seu jogador terá.*
> **1–4:** 2★ · **5–8:** 3★ · **9–11:** 4★ · **12:** 5★`,
                    [confirmRow(fintasId, ids.respecCancel, "Roletar")],
                ),
            );
        };
        let allocation: { kind: "create"; skill: string } | { kind: "respec"; sheetId: string; faces: string[] } | undefined;
        const finishCreation = async (
            source: StringSelectMenuInteraction | ModalMessageModalSubmitInteraction | ButtonInteraction,
            skill: string,
            faces?: string[],
        ) => {
            if (!pendingPosition || !pendingName || !pendingGender || (needsNationality && !pendingCountry)) {
                await source.followUp({
                    content: "Escolhe a posição de novo em `/ficha`.",
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            try {
                const result = await createNationalSheet(client.prisma, interaction.guild, pendingCountry, {
                    discordId: interaction.user.id,
                    name: pendingName,
                    gender: pendingGender,
                    position: pendingPosition,
                    skillId: skill,
                    promiseFaces: faces,
                });
                const rolesSynced = await syncPlayerRoles(client, interaction.guildId, interaction.user.id);
                creationRoll = undefined;
                if (source.isButton() && source.customId === fintasId && result.fintasRoll !== null) {
                    await source.editReply(
                        creationRollPayload(
                            "fintas",
                            `> *Você tirou **${result.fintasRoll}** no d12 e ficou com **${result.sheet.fintas}★ de fintas**.*`,
                            [confirmRow(finishId, ids.respecCancel, "Ver ficha")],
                        ),
                    );
                } else {
                    leftHub = true;
                    await this.replySheet(client, source, interaction.user.id, message, true);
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
                    allocation = { kind: "create", skill };
                    await source.editReply(
                        creationRollPayload(
                            "promise",
                            `> *Você tirou **${error.roll}** no d12 e ganhou **Promessa**! Distribua as três faces entre seus atributos treináveis.*`,
                            [confirmRow(allocationId, ids.respecCancel, "Distribuir faces")],
                        ),
                    );
                    return;
                }
                if (!(error instanceof NationalityError)) throw error;
                await source.followUp({ content: error.message, flags: MessageFlags.Ephemeral });
                if (
                    error.chooseAgain &&
                    interaction.guild &&
                    needsNationality &&
                    !sheetNationality((await getSheet(client, interaction.user.id))?.stats)
                ) {
                    creationRoll = undefined;
                    pendingCountry = null;
                    pendingPosition = null;
                    await source.editReply({
                        content: "",
                        ...(await availableNationalityPayload(interaction.guild, interaction.user.id, nationalityIds)),
                    });
                }
            }
        };

        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.hubId, ids.skillId, ...nationalityIds, professionId],
            skipDefer: true,
            time: 180_000,
            multiple: true,
            onCollect: async (select) => {
                if (nationalityIds.includes(select.customId)) {
                    await select.deferUpdate();
                    const country = nationalityByCode(select.values[0]);
                    if (pendingProfession === "influencer") {
                        if (pendingName && country) await finishInfluencer(select, country);
                        return;
                    }
                    if (!needsNationality || !pendingName || !country) return;
                    pendingCountry = country;
                    positionIndex = 0;
                    pendingPosition = RP_POSITIONS[positionIndex];
                    await select.editReply({
                        embeds: [positionPreviewEmbed(pendingPosition, positionIndex)],
                        components: [positionPreviewButtons(ids.positionPrevious, ids.positionConfirm, ids.positionNext, positionIndex)],
                        files: [positionPreviewBanner(pendingPosition)],
                        attachments: [],
                    });
                    return;
                }
                if (select.customId === professionId) {
                    await select.deferUpdate();
                    const profession = parseProfession(select.values[0]);
                    if (!pendingName || !pendingGender || !profession) return;
                    pendingProfession = profession;
                    await continueCreation(select);
                    return;
                }
                if (select.customId === ids.hubId && (select.values[0] === "ver_perfil" || select.values[0] === "encerrar")) {
                    await select.deferUpdate();
                    const action: InfluencerHubAction = select.values[0];
                    const profile = await findInfluencer(client.prisma, interaction.user.id);
                    if (!profile) {
                        await select.followUp({ content: "Você não tem cadastro de Influencer neste Discord.", flags: MessageFlags.Ephemeral });
                        return;
                    }
                    await select.editReply(
                        action === "ver_perfil"
                            ? influencerHubPayload(ids.hubId, profile)
                            : influencerCloseConfirmPayload(influencerCloseId, ids.respecCancel),
                    );
                    return;
                }
                if (select.customId === ids.hubId) {
                    const action = select.values[0] as FichaHubAction;
                    if (action === "criar") {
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
                            await submitted.reply({
                                content: "Escolha Homem ou Mulher para o seu personagem.",
                                flags: MessageFlags.Ephemeral,
                            });
                            return;
                        }
                        pendingName = name;
                        pendingGender = gender;
                        await submitted.deferUpdate();
                        if (!existing) {
                            // Cadastro novo escolhe a profissão; quem reconfigura uma ficha resetada já é Jogador.
                            await submitted.editReply(professionPayload(professionId));
                            return;
                        }
                        pendingProfession = "jogador";
                        await continueCreation(submitted, existing.stats);
                        return;
                    }
                    await select.deferUpdate();
                    if (action === "ver") {
                        leftHub = true;
                        return this.replySheet(client, select, interaction.user.id, message);
                    }
                    if (action === "carreira") {
                        const sheet = await getSheet(client, interaction.user.id);
                        if (!sheet?.skillId) {
                            await select.followUp({
                                content: "Configure sua ficha para acessar a carreira.",
                                flags: MessageFlags.Ephemeral,
                            });
                            return;
                        }
                        leftHub = true;
                        return this.replyCareer(client, select, interaction.user.id, message);
                    }
                    if (action === "treinar") {
                        const sheet = await getSheet(client, interaction.user.id);
                        if (!sheet) {
                            await select.followUp({
                                embeds: [trainErrorEmbed("Não há ficha neste Discord.")],
                            });
                            return;
                        }
                        const result = await resolveTraining(client, sheet);
                        if (!result.ok) {
                            await select.followUp({
                                embeds: [
                                    trainErrorEmbed(
                                        result.reason === "cooldown"
                                            ? "Você já treinou hoje. Volte amanhã para treinar novamente."
                                            : "Não foi possível concluir o treino. Tente novamente abrindo o painel da ficha.",
                                    ),
                                ],
                            });
                            return;
                        }
                        await select.followUp({
                            embeds: [trainingResultEmbed(result.outcome, result.sheet.xp, result.sheet.promiseDiscounts)],
                            files: [fichaTrainingResultBannerAttachment()],
                        });
                        return;
                    }
                    if (action === "atribuir_treino") {
                        const sheet = await getSheet(client, interaction.user.id);
                        if (!sheet) {
                            await select.followUp({
                                embeds: [trainErrorEmbed("Não há ficha neste Discord.")],
                                flags: MessageFlags.Ephemeral,
                            });
                            return;
                        }
                        leftHub = true;
                        return this.replySheet(client, select, interaction.user.id, message, false, true);
                    }
                    if (action === "redistribuir") {
                        const sheet = await getSheet(client, interaction.user.id);
                        allocation = sheet?.promiseFaces?.length
                            ? { kind: "respec", sheetId: sheet.uuid, faces: sheet.promiseFaces }
                            : undefined;
                        await select.editReply({
                            content: allocation ? "Escolha novamente onde aplicar as três faces de Promessa." : "",
                            embeds: [resetAttributeEmbed(Boolean(allocation))],
                            components: [
                                confirmRow(allocation ? allocationId : ids.respecConfirm, ids.respecCancel, "Confirmar redistribuir"),
                            ],
                            files: [fichaResetBannerAttachment()],
                            attachments: [],
                        });
                    }
                    return;
                }
                if (select.customId === ids.skillId) {
                    await select.deferUpdate();
                    if (!pendingPosition || !pendingName || !pendingGender || (needsNationality && !pendingCountry)) return;
                    const skill = select.values[0];
                    if (await getSheet(client, interaction.user.id)) {
                        await finishCreation(select, skill);
                        return;
                    }
                    creationRoll = { stage: "promise", skill };
                    await select.editReply(
                        creationRollPayload(
                            "promise",
                            "> *Role um d12 para descobrir se seu jogador é **Promessa**. Com **11 ou 12**, você ganha três faces extras e paga **4 XP** nas três próximas melhorias.*",
                            [confirmRow(promiseId, ids.respecCancel, "Roletar")],
                        ),
                    );
                }
            },
            onEnd: async () => {
                if (!leftHub) await message.edit({ components: [] }).catch(() => undefined);
            },
        });

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [allocationId],
            skipDefer: true,
            time: 180_000,
            multiple: true,
            onCollect: async (button) => {
                const request = allocation;
                if (!request || leftHub) {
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
                if (leftHub || allocation !== request) return;
                const faces = [0, 1, 2].map((index) => submitted.fields.getStringSelectValues(`face${index}`)[0] ?? "");
                if (request.kind === "create") {
                    if (!pendingPosition) return;
                    const error = allocatePromise(initialSheetProgress(pendingPosition), faces);
                    if (error) {
                        await submitted.followUp({ content: error, flags: MessageFlags.Ephemeral });
                        return;
                    }
                    allocation = undefined;
                    await showFintas(
                        submitted,
                        request.skill,
                        "> *Você ganhou **Promessa** e escolheu onde distribuir as três faces.*",
                        faces,
                    );
                    return;
                }
                const result = await respecSheet(client.prisma, interaction.user.id, faces, request.sheetId);
                if (!result.ok) {
                    await submitted.followUp({ content: result.cause, flags: MessageFlags.Ephemeral });
                    return;
                }
                leftHub = true;
                await this.replySheet(client, submitted, interaction.user.id, message);
            },
        });

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [
                ids.positionPrevious,
                ids.positionConfirm,
                ids.positionNext,
                ids.respecConfirm,
                ids.respecCancel,
                promiseId,
                fintasId,
                finishId,
                influencerCloseId,
            ],
            time: 180_000,
            multiple: true,
            onCollect: async (button) => {
                if (leftHub) return;
                if (button.customId === promiseId) {
                    if (creationRoll?.stage !== "promise") return;
                    const { skill } = creationRoll;
                    const account = await getOrCreatePromiseRoll(client.prisma, interaction.user.id);
                    if (!account.used && isPromiseRoll(account.roll)) {
                        creationRoll = undefined;
                        allocation = { kind: "create", skill };
                        await button.editReply(
                            creationRollPayload(
                                "promise",
                                `> *Você tirou **${account.roll}** no d12 e ganhou **Promessa**! Distribua as três faces entre seus atributos treináveis.*`,
                                [confirmRow(allocationId, ids.respecCancel, "Distribuir faces")],
                            ),
                        );
                    } else {
                        const result = account.used
                            ? "> *Seu personagem já usou o sorteio de Promessa.*"
                            : `> *Você tirou **${account.roll}** no d12. Seu jogador não ganhou Promessa.*`;
                        await showFintas(button, skill, result);
                    }
                    return;
                }
                if (button.customId === fintasId) {
                    if (creationRoll?.stage !== "fintas") return;
                    await finishCreation(button, creationRoll.skill, creationRoll.faces);
                    return;
                }
                if (button.customId === finishId) {
                    leftHub = true;
                    await this.replySheet(client, button, interaction.user.id, message, true);
                    return;
                }
                if (button.customId === ids.positionPrevious || button.customId === ids.positionNext) {
                    const direction = button.customId === ids.positionPrevious ? -1 : 1;
                    positionIndex = Math.max(0, Math.min(RP_POSITIONS.length - 1, positionIndex + direction));
                    pendingPosition = RP_POSITIONS[positionIndex];
                    await button.editReply({
                        embeds: [positionPreviewEmbed(pendingPosition, positionIndex)],
                        components: [positionPreviewButtons(ids.positionPrevious, ids.positionConfirm, ids.positionNext, positionIndex)],
                        files: [positionPreviewBanner(pendingPosition)],
                        attachments: [],
                    });
                    return;
                }
                if (button.customId === ids.positionConfirm) {
                    if (!pendingPosition) return;
                    await button.editReply({
                        embeds: [createSkillStepEmbed()],
                        components: [createSkillSelect(ids.skillId)],
                        files: [fichaSkillsAttachment()],
                        attachments: [],
                    });
                    return;
                }
                if (button.customId === influencerCloseId) {
                    const done = await closeInfluencer(client.prisma, interaction.guildId, interaction.user.id);
                    if (!done.ok) {
                        await button.followUp({ content: done.cause, flags: MessageFlags.Ephemeral });
                        return;
                    }
                    leftHub = true;
                    await button.editReply(influencerClosedPayload());
                    if (!(await syncPlayerRoles(client, interaction.guildId, interaction.user.id)))
                        await button.followUp({ content: ROLES_PENDING, flags: MessageFlags.Ephemeral });
                    return;
                }
                if (button.customId === ids.respecCancel) {
                    allocation = undefined;
                    creationRoll = undefined;
                    const profile = await findInfluencer(client.prisma, interaction.user.id);
                    if (profile) {
                        await button.editReply(influencerHubPayload(ids.hubId, profile));
                        return;
                    }
                    const sheet = await getSheet(client, interaction.user.id);
                    await button.editReply({
                        content: "",
                        embeds: [sheetHubEmbed(Boolean(sheet), Boolean(sheet && !sheet.skillId), sheet)],
                        components: [sheetHubSelect(ids.hubId, Boolean(sheet), Boolean(sheet && !sheet.skillId))],
                        files: [fichaHubBannerAttachment()],
                        attachments: [],
                    });
                    return;
                }
                const done = await respecSheet(client.prisma, interaction.user.id);
                if (!done.ok) {
                    await button.followUp({
                        embeds: [trainErrorEmbed(done.cause)],
                        flags: MessageFlags.Ephemeral,
                    });
                    return;
                }
                leftHub = true;
                return this.replySheet(client, button, interaction.user.id, message);
            },
        });
    }

    private ids(): SheetIds {
        return {
            prev: randomUUID(),
            next: randomUUID(),
            select: randomUUID(),
            confirm: randomUUID(),
            cancel: randomUUID(),
        };
    }

    private async replySheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction | MessageComponentInteraction | ModalMessageModalSubmitInteraction,
        discordId: string,
        message?: Message,
        showNextStep = false,
        showTrainingPrompt = false,
    ) {
        const sheet = await getSheet(client, discordId);
        if (!sheet) {
            if (interaction.isChatInputCommand()) {
                return replySceneError(interaction, {
                    title: "Sem ficha",
                    cause: "Não há ficha neste Discord.",
                    command: "/ficha",
                });
            }
            await interaction.followUp({
                embeds: [trainErrorEmbed("Não há ficha neste Discord.")],
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        const user = interaction.user.id === discordId ? interaction.user : await client.users.fetch(discordId);
        const sheetIds = this.ids();
        const canTrain = interaction.user.id === discordId;
        const payload = sheetPayload(client, user, sheet, sheetIds, 0, canTrain, canTrain, showNextStep, showTrainingPrompt);
        const body = { embeds: payload.embeds, files: payload.files, components: payload.components };
        const editBody = { ...body, content: "", attachments: [] };
        const sent =
            message ??
            (interaction.deferred || interaction.replied
                ? await interaction.editReply(editBody)
                : (await interaction.reply({ ...body, withResponse: true })).resource?.message);
        if (message) await interaction.editReply(editBody);
        if (sent) this.bindSheet(client, interaction, sent as Message, sheetIds, canTrain, showNextStep, showTrainingPrompt);
    }

    private async replyCareer(client: DreemyClient, select: MessageComponentInteraction, discordId: string, message: Message) {
        const selectId = randomUUID();
        const navigationIds = { newer: randomUUID(), total: randomUUID(), older: randomUUID() };
        let user = discordId === select.user.id ? select.user : await client.users.fetch(discordId);
        let career = await playerCareer(client.prisma, select.guildId!, discordId);
        let page: CareerPage = careerYears(career)[0] ?? null;
        let busy = false;
        const render = async (target: { editReply: (data: object) => Promise<unknown> }) => {
            const embed = careerEmbed(user, career, page, (name) => {
                const normalize = (value: string) =>
                    value
                        .normalize("NFD")
                        .replace(/[\u0300-\u036f]/g, "")
                        .toLowerCase()
                        .replace(/[^a-z0-9]/g, "");
                return client.emojis.cache.find((emoji) => normalize(emoji.name ?? "") === normalize(name))?.toString() ?? name;
            });
            const currentPage = page === null || page === careerYears(career)[0];
            const club = currentPage ? career.identity?.club : career.seasons.find((season) => season.season === page)?.clubs?.[0];
            const crest = club ? clubCrestFor(club) : null;
            if (crest) embed.setThumbnail(crest.url);
            await target.editReply({
                embeds: [embed],
                components: [
                    careerUserSelect(selectId),
                    careerNavigation(career, page, navigationIds, user.id === select.user.id && Boolean(career.identity?.look)),
                ],
                files: crest ? [crest.file] : [],
                attachments: [],
            });
        };
        await render(select);
        const buttons = collectButtons({
            client,
            message,
            allowedUserIds: [select.user.id],
            customIds: Object.values(navigationIds),
            time: 180_000,
            multiple: true,
            onCollect: async (button) => {
                if (busy) return;
                busy = true;
                try {
                    const years = careerYears(career);
                    const index = page === null ? -1 : years.indexOf(page);
                    if (button.customId === navigationIds.total) page = page === null ? (years[0] ?? null) : null;
                    else if (button.customId === navigationIds.newer && index > 0) page = years[index - 1];
                    else if (button.customId === navigationIds.older && index >= 0 && index < years.length - 1) page = years[index + 1];
                    await render(button);
                } finally {
                    busy = false;
                }
            },
        });
        collectUserSelect({
            client,
            message,
            allowedUserIds: [select.user.id],
            customIds: [selectId],
            time: 180_000,
            multiple: true,
            onCollect: async (picker) => {
                if (busy) return;
                busy = true;
                try {
                    const id = picker.values[0];
                    const nextUser = id === select.user.id ? select.user : await client.users.fetch(id);
                    const nextCareer = await playerCareer(client.prisma, select.guildId!, id);
                    user = nextUser;
                    career = nextCareer;
                    page = careerYears(career)[0] ?? null;
                    await render(picker);
                } finally {
                    busy = false;
                }
            },
            onEnd: async () => {
                buttons.stop();
                await message.edit({ components: [] }).catch(() => undefined);
            },
        });
    }

    private bindSheet(
        client: DreemyClient,
        interaction: ChatInputCommandInteraction | MessageComponentInteraction | ModalMessageModalSubmitInteraction,
        message: Message,
        ids: SheetIds,
        canTrain: boolean,
        showNextStep: boolean,
        showTrainingPrompt: boolean,
    ) {
        let page = 0;
        let pending: RpAttr | null = null;

        const render = async (
            buttonOrSelect: { editReply: (data: object) => Promise<unknown> },
            sheet: NonNullable<Awaited<ReturnType<typeof getSheet>>>,
        ) => {
            await buttonOrSelect.editReply(
                sheetPayload(client, interaction.user, sheet, ids, page, canTrain, canTrain, showNextStep, showTrainingPrompt),
            );
        };

        collectButtons({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.prev, ids.next, ids.confirm, ids.cancel],
            time: 180_000,
            multiple: true,
            onCollect: async (button) => {
                const sheet = await getSheet(client, interaction.user.id);
                if (!sheet) return;
                if (button.customId === ids.prev) {
                    page = Math.max(0, page - 1);
                    await render(button, sheet);
                    return;
                }
                if (button.customId === ids.next) {
                    page = Math.min(FICHA_PAGE_COUNT - 1, page + 1);
                    await render(button, sheet);
                    return;
                }
                if (button.customId === ids.cancel) {
                    pending = null;
                    await render(button, sheet);
                    return;
                }
                if (button.customId === ids.confirm && pending) {
                    const result = await applyTrainPoint(client, sheet, pending, true);
                    pending = null;
                    if (!result.ok) {
                        await button.followUp({ embeds: [trainErrorEmbed(result.error)], flags: MessageFlags.Ephemeral });
                        return;
                    }
                    await render(button, result.sheet);
                }
            },
            onEnd: async () => {
                await message.edit({ components: [] }).catch(() => undefined);
            },
        });
        collectSelect({
            client,
            message,
            allowedUserIds: [interaction.user.id],
            customIds: [ids.select],
            time: 180_000,
            multiple: true,
            onCollect: async (select) => {
                const attr = select.values[0] as RpAttr;
                const sheet = await getSheet(client, interaction.user.id);
                if (!sheet) return;
                const result = await applyTrainPoint(client, sheet, attr, false);
                if (!result.ok && result.needsConfirm) {
                    pending = result.needsConfirm;
                    await select.editReply({
                        embeds: [thirdSlotEmbed(result.needsConfirm)],
                        components: [confirmThirdSlot(ids.confirm, ids.cancel)],
                        files: [],
                    });
                    return;
                }
                if (!result.ok) {
                    await select.followUp({ embeds: [trainErrorEmbed(result.error)], flags: MessageFlags.Ephemeral });
                    return;
                }
                await render(select, result.sheet);
            },
        });
    }
}
