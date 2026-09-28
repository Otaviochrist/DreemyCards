import {
    ActionRowBuilder,
    ButtonInteraction,
    ModalBuilder,
    ModalSubmitInteraction,
    TextInputBuilder,
    TextInputStyle,
} from "discord.js";
import type DreemyClient from "../client";
import { createEmptyJogadores } from "../controllers/formationController";
import { isUserBlacklisted } from "../security/authorization";

export async function handleRegisterButton(
    client: DreemyClient,
    interaction: ButtonInteraction,
): Promise<void> {
    if (await isUserBlacklisted(client, interaction.user.id)) {
        await interaction.reply({ content: "Você está impedido de utilizar este bot.", ephemeral: true });
        return;
    }
    const modal = new ModalBuilder()
        .setCustomId("register:modal")
        .setTitle("Registar equipa")
        .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
                new TextInputBuilder()
                    .setCustomId("sigla")
                    .setLabel("Sigla (3 a 4 caracteres)")
                    .setStyle(TextInputStyle.Short)
                    .setMinLength(3)
                    .setMaxLength(4)
                    .setRequired(true),
            ),
            new ActionRowBuilder<TextInputBuilder>().addComponents(
                new TextInputBuilder()
                    .setCustomId("time")
                    .setLabel("Nome da equipa (4 a 24 caracteres)")
                    .setStyle(TextInputStyle.Short)
                    .setMinLength(4)
                    .setMaxLength(24)
                    .setRequired(true),
            ),
        );
    await interaction.showModal(modal);
}

export async function handleRegisterModal(
    client: DreemyClient,
    interaction: ModalSubmitInteraction,
): Promise<void> {
    if (await isUserBlacklisted(client, interaction.user.id)) {
        await interaction.reply({ content: "Você está impedido de utilizar este bot.", ephemeral: true });
        return;
    }
    const sigla = interaction.fields.getTextInputValue("sigla").trim().toUpperCase();
    const timeName = interaction.fields.getTextInputValue("time").trim();
    if (sigla.length < 3 || sigla.length > 4 || timeName.length < 4 || timeName.length > 24) {
        await interaction.reply({ content: "Verifique o tamanho da sigla e do nome da equipa.", ephemeral: true });
        return;
    }

    await client.prisma.dreemycards_users.upsert({
        where: { id: interaction.user.id },
        update: { timeName, timeSigla: sigla },
        create: {
            id: interaction.user.id,
            timeName,
            timeSigla: sigla,
            money: 0,
            vantages: { premium: false, booster: false },
            functionalities: {},
            elenco: [],
            jogadores: createEmptyJogadores(),
        },
    });
    await interaction.reply({
        content: `Equipa **[${sigla}] ${timeName}** registada com sucesso.`,
        ephemeral: true,
    });
}
