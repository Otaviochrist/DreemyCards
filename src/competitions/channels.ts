import { PermissionFlagsBits } from "discord.js";
import type DreemyClient from "../client";
export async function validateCompetitionChannel(client: DreemyClient, id: string, guildId: string) {
    const channel = await client.channels.fetch(id).catch(() => null);
    if (!channel?.isSendable() || !("guildId" in channel) || channel.guildId !== guildId || !("permissionsFor" in channel))
        throw new Error("Escolha um canal de texto deste servidor.");
    const permissions = channel.permissionsFor(client.user!);
    if (
        !permissions?.has([
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.ReadMessageHistory,
        ])
    )
        throw new Error("O bot precisa ver o canal, enviar mensagens/embeds/arquivos e ler o histórico para atualizar a tabela.");
}
