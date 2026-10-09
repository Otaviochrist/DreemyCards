import { ActionRowBuilder, ButtonInteraction, ModalBuilder, ModalSubmitInteraction, TextInputBuilder, TextInputStyle } from "discord.js";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { walletBalance } from "../economy/wallet";
import type DreemyClient from "../client";
import { createEmptyJogadores } from "../controllers/formationController";
import { isUserBlacklisted } from "../security/authorization";
import { MESSAGES, replyError, replySuccess } from "../ui/theme";

const SIGLA_PATTERN = /^[A-Z0-9]{3,4}$/;
/** Letras (com acento), números, espaço e . - ' — sem símbolos de markdown ou menção. */
const TEAM_NAME_PATTERN = /^[\p{L}\p{N} .'-]{4,24}$/u;

export function validateTeam(siglaRaw: string, nameRaw: string): { sigla: string; timeName: string } | { error: string } {
    const sigla = siglaRaw.trim().toUpperCase();
    const timeName = nameRaw.trim().replace(/\s+/g, " ");
    if (!SIGLA_PATTERN.test(sigla)) return { error: "A sigla deve ter 3 ou 4 letras ou números." };
    if (!TEAM_NAME_PATTERN.test(timeName)) {
        return { error: "O nome do time deve ter de 4 a 24 caracteres: letras, números, espaço, ponto, hífen ou apóstrofo." };
    }
    return { sigla, timeName };
}

export async function handleRegisterButton(client: DreemyClient, interaction: ButtonInteraction): Promise<void> {
    if (await isUserBlacklisted(client, interaction.user.id)) {
        await replyError(interaction, MESSAGES.blacklisted);
        return;
    }
    const modal = new ModalBuilder()
        .setCustomId("register:modal")
        .setTitle("Registrar time")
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
                    .setLabel("Nome do time (4 a 24 caracteres)")
                    .setStyle(TextInputStyle.Short)
                    .setMinLength(4)
                    .setMaxLength(24)
                    .setRequired(true),
            ),
        );
    await interaction.showModal(modal);
}

export async function handleRegisterModal(client: DreemyClient, interaction: ModalSubmitInteraction): Promise<void> {
    if (await isUserBlacklisted(client, interaction.user.id)) {
        await replyError(interaction, MESSAGES.blacklisted);
        return;
    }
    const result = validateTeam(interaction.fields.getTextInputValue("sigla"), interaction.fields.getTextInputValue("time"));
    if ("error" in result) {
        await replyError(interaction, result.error);
        return;
    }
    const { sigla, timeName } = result;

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
            jogadores: createEmptyJogadores() as InputJsonValue,
        },
    });
    await walletBalance(client.prisma, interaction.user.id);
    await replySuccess(interaction, `Time [${sigla}] ${timeName} registrado. Próximo passo: abra o pack diário com /pack.`);
}
