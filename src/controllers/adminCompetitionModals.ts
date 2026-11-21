import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { beginPreseason, WIZARD_PREFIX } from "./competitionWizard";
import { validateCompetitionChannel } from "../competitions/channels";
import { createEdition, registerNpc } from "../competitions/service";
import { competitionTemplateData } from "../config/competitionTemplates";
import { competitionCreateValues } from "./competitionCreateUi";
import { okText } from "../ui/theme";
import type { AdminModalHandler } from "./adminModalContext";

export const COMPETITION_MODALS: Record<string, AdminModalHandler> = {
    competicao_criar: async ({ client, interaction, actorId }) => {
        const values = competitionCreateValues(interaction);
        const data = competitionTemplateData(values.modelo, values.temporada, values.canal);
        await validateCompetitionChannel(client, data.channelId, interaction.guildId!);
        if (data.preset === "preseason") {
            await interaction.editReply(beginPreseason(interaction, data.season, data.channelId));
            return;
        }
        const e = await createEdition(client.prisma, { id: actorId, guildId: interaction.guildId!, staff: true }, data);
        await interaction.editReply({
            content: okText(`**${data.name} ${data.season}** criado. Continue a configuração por etapas.`),
            components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`${WIZARD_PREFIX}view:${e.uuid}:-:-`)
                        .setLabel("Configurar campeonato")
                        .setStyle(ButtonStyle.Primary),
                ),
            ],
        });
        return;
    },
    competicao_npc: async ({ client, interaction, actorId, field, done }) => {
        const npc = await registerNpc(
            client.prisma,
            { id: actorId, guildId: interaction.guildId!, staff: true },
            field("nome"),
            field("escudo"),
        );
        return done(`NPC sem orçamento cadastrado: **${npc.name}** · \`npc:${npc.uuid}\`.`);
    },
};
