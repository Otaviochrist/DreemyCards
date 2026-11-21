import { AttachmentBuilder } from "discord.js";
import { careerBySheet } from "../competitions/career";
import { parseDice } from "../rp/store";
import { audit } from "../security/audit";
import { isDiscordSnowflake } from "../security/authorization";
import type { AdminModalHandler } from "./adminModalContext";

export const SHEET_MODALS: Record<string, AdminModalHandler> = {
    ficha_consultar: async ({ client, interaction, field, fail }) => {
        const id = field("id");
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) return fail("ID de ficha inválido.");
        const active = await client.prisma.dreemyrp_sheets.findUnique({
            where: isDiscordSnowflake(id) ? { discordId: id } : { uuid: id },
        });
        const archive = active ? null : await client.prisma.dreemyrp_sheet_archive.findUnique({ where: { uuid: id } });
        const record = active ?? archive;
        if (!record) return fail("Ficha não encontrada.");
        const career = await careerBySheet(client.prisma, interaction.guildId!, record.discordId, record.uuid);
        await interaction.editReply({
            content: `**Ficha ${archive ? "arquivada" : "atual"}** · ID: \`${record.uuid}\`\nCarreira neste servidor: ${career.total.games} jogos oficiais, ${career.total.goals} gols e ${career.total.assists} assistências.`,
            files: [new AttachmentBuilder(Buffer.from(JSON.stringify(archive?.snapshot ?? active, null, 2)), { name: "ficha.json" })],
            allowedMentions: { parse: [] },
        });
        return;
    },
    lesao: async ({ client, actorId, field, done, fail }) => {
        const targetId = field("usuario");
        if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
        const gamesRaw = field("jogos");
        if (!/^\d+$/.test(gamesRaw)) return fail("Quantidade de jogos inválida.");
        const games = Number.parseInt(gamesRaw, 10);
        if (games < 0 || games > 20) return fail("Jogos fora do limite (0 a 20).");
        const sheet = await client.prisma.dreemyrp_sheets.findUnique({ where: { discordId: targetId } });
        if (!sheet) return fail("Sem ficha.");
        await client.prisma.dreemyrp_sheets.update({ where: { uuid: sheet.uuid }, data: { injuryGames: games } });
        parseDice(sheet.dice);
        await audit(client, { actorId, action: "rp.injury", targetId, details: { games } });
        return done(`Lesão de <@${targetId}>: ${games} jogo(s).`);
    },
};
