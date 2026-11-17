import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonInteraction,
    ButtonStyle,
    ChatInputCommandInteraction,
    MessageFlags,
    StringSelectMenuBuilder,
    StringSelectMenuInteraction,
} from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { RARITY_LABEL } from "../../config/economy";
import { collectButtons, collectSelect } from "../../controllers/collectorController";
import { POSITIONS, POSITION_NAMES, getSlot, isFilled, slotCandidates, type PositionDef } from "../../controllers/formationController";
import { listMatchesForUser, recordForUser } from "../../controllers/matchHistory";
import { pageOf } from "../../functions/pagination";
import { resetCooldown } from "../../security/rateLimit";
import { changeLineup, loadLineup } from "../../services/lineupService";
import { teamEmbed, teamImage } from "../../ui/teamPanel";
import { MESSAGES, denyText, replyError } from "../../ui/theme";

/** Limite de opções de um menu de seleção do Discord. */
const MENU_PAGE_SIZE = 25;
const EDIT_TIMEOUT_MS = 5 * 60_000;

type EditState = { mode: "idle" | "add" | "remove"; slot: PositionDef | null; page: number };

export default class extends Command {
    constructor() {
        super("time", "Veja o time escalado no DreemyCards.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly().addUserOption((option) =>
            option.setName("usuario").setDescription("Mencione um usuário para ver o time dele.").setRequired(false),
        );
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const target = interaction.options.getUser("usuario") ?? interaction.user;
        const isSelf = target.id === interaction.user.id;
        if (!interaction.deferred && !interaction.replied) await interaction.deferReply();
        const loaded = await loadLineup(client.prisma, client.catalog, target.id);
        if (!loaded) {
            await resetCooldown("time", interaction.user.id);
            return replyError(interaction, isSelf ? MESSAGES.notRegistered : MESSAGES.targetNotRegistered);
        }
        const { user } = loaded;
        let lineup = loaded.lineup;
        const [image, matches] = await Promise.all([teamImage(user, lineup), listMatchesForUser(client, user.id, 50)]);
        const record = recordForUser(matches, user.id);

        if (!isSelf) {
            return interaction.editReply({ embeds: [teamEmbed(client, user, lineup, record, false)], files: [image] });
        }

        const ids = {
            add: randomUUID(),
            remove: randomUUID(),
            cancel: randomUUID(),
            prev: randomUUID(),
            next: randomUUID(),
            slotMenu: randomUUID(),
            playerMenu: randomUUID(),
        };
        const state: EditState = { mode: "idle", slot: null, page: 0 };
        let owned = loaded.owned;

        const components = () => {
            const actions = new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder()
                    .setCustomId(ids.add)
                    .setLabel("Colocar jogador")
                    .setEmoji("➕")
                    .setStyle(state.mode === "add" ? ButtonStyle.Primary : ButtonStyle.Success),
                new ButtonBuilder()
                    .setCustomId(ids.remove)
                    .setLabel("Tirar jogador")
                    .setEmoji("➖")
                    .setStyle(state.mode === "remove" ? ButtonStyle.Primary : ButtonStyle.Danger),
            );
            if (state.mode !== "idle") {
                actions.addComponents(new ButtonBuilder().setCustomId(ids.cancel).setLabel("Cancelar").setStyle(ButtonStyle.Secondary));
            }
            const rows: Array<ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>> = [actions];
            if (state.mode === "idle") return rows;

            if (!state.slot) {
                const slots = POSITIONS.filter((def) => state.mode === "add" || isFilled(getSlot(lineup, def)));
                rows.push(
                    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                        new StringSelectMenuBuilder()
                            .setCustomId(ids.slotMenu)
                            .setPlaceholder(state.mode === "add" ? "Qual posição você quer trocar?" : "Qual posição liberar?")
                            .addOptions(
                                slots.map((def) => {
                                    const slot = getSlot(lineup, def);
                                    return {
                                        label: def.label,
                                        value: def.choice,
                                        description: isFilled(slot) ? `${slot.nome} · ${slot.overall}`.slice(0, 100) : "vazio",
                                    };
                                }),
                            ),
                    ),
                );
                return rows;
            }

            const current = getSlot(lineup, state.slot);
            const page = pageOf(slotCandidates(owned, lineup, state.slot), state.page, MENU_PAGE_SIZE);
            state.page = page.page;
            const placeholder = [
                state.slot.label,
                isFilled(current) ? `atual: ${current.nome}` : null,
                page.totalPages > 1 ? `página ${page.page + 1}/${page.totalPages}` : null,
            ]
                .filter(Boolean)
                .join(" · ");
            rows.push(
                new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                    new StringSelectMenuBuilder()
                        .setCustomId(ids.playerMenu)
                        .setPlaceholder(placeholder.slice(0, 150))
                        .addOptions(
                            page.items.map((player) => ({
                                label: player.nome.slice(0, 100),
                                value: player.id,
                                description: `Overall ${player.overall} · hab. ${player.habilidade} · ${RARITY_LABEL[player.raridade] ?? player.raridade}`,
                            })),
                        ),
                ),
            );
            if (page.totalPages > 1) {
                rows.push(
                    new ActionRowBuilder<ButtonBuilder>().addComponents(
                        new ButtonBuilder()
                            .setCustomId(ids.prev)
                            .setLabel("Anterior")
                            .setStyle(ButtonStyle.Secondary)
                            .setDisabled(page.page === 0),
                        new ButtonBuilder()
                            .setCustomId(ids.next)
                            .setLabel("Próxima")
                            .setStyle(ButtonStyle.Secondary)
                            .setDisabled(page.page >= page.totalPages - 1),
                    ),
                );
            }
            return rows;
        };

        const resetState = () => {
            state.mode = "idle";
            state.slot = null;
            state.page = 0;
        };

        const notice = (component: ButtonInteraction | StringSelectMenuInteraction, message: string) =>
            component.followUp({ content: denyText(message), flags: MessageFlags.Ephemeral });

        /** O serviço revalida a posse e grava atomicamente, mesmo com o painel antigo aberto. */
        const applyChange = async (
            component: ButtonInteraction | StringSelectMenuInteraction,
            def: PositionDef,
            playerId: string | null,
        ) => {
            const result = await changeLineup(
                client.prisma,
                client.catalog,
                user.id,
                playerId ? { mode: "set", position: def.choice, player: playerId } : { mode: "reset", position: def.choice },
            );
            if (!result.ok) return notice(component, result.error);
            owned = result.owned;
            lineup = result.lineup;
            resetState();
            await component.editReply({
                embeds: [teamEmbed(client, user, lineup, record, true)],
                files: [await teamImage(user, lineup)],
                attachments: [],
                components: components(),
            });
        };

        const message = await interaction.editReply({
            embeds: [teamEmbed(client, user, lineup, record, true)],
            files: [image],
            components: components(),
        });

        collectButtons({
            client,
            message,
            allowedUserIds: [user.id],
            customIds: [ids.add, ids.remove, ids.cancel, ids.prev, ids.next],
            time: EDIT_TIMEOUT_MS,
            multiple: true,
            onCollect: async (button) => {
                if (button.customId === ids.cancel) resetState();
                if (button.customId === ids.add || button.customId === ids.remove) {
                    const mode = button.customId === ids.add ? "add" : "remove";
                    if (mode === "remove" && !POSITIONS.some((def) => isFilled(getSlot(lineup, def)))) {
                        return notice(button, "Nenhum jogador está escalado.");
                    }
                    state.mode = mode;
                    state.slot = null;
                    state.page = 0;
                }
                if (button.customId === ids.prev) state.page -= 1;
                if (button.customId === ids.next) state.page += 1;
                await button.editReply({ components: components() });
            },
            onEnd: async () => {
                await interaction.editReply({ components: [] });
            },
        });

        collectSelect({
            client,
            message,
            allowedUserIds: [user.id],
            customIds: [ids.slotMenu, ids.playerMenu],
            time: EDIT_TIMEOUT_MS,
            multiple: true,
            onCollect: async (select) => {
                if (select.customId === ids.slotMenu) {
                    const def = POSITIONS.find((position) => position.choice === select.values[0]);
                    if (!def) return;
                    if (state.mode === "remove") return applyChange(select, def, null);
                    if (slotCandidates(owned, lineup, def).length === 0) {
                        await notice(select, `Você não tem ${POSITION_NAMES[def.pos]} disponível para ${def.label}.`);
                        return select.editReply({ components: components() });
                    }
                    state.slot = def;
                    state.page = 0;
                    return select.editReply({ components: components() });
                }
                if (select.customId === ids.playerMenu && state.slot) {
                    return applyChange(select, state.slot, select.values[0]);
                }
            },
        });
    }
}
