import { AttachmentBuilder, EmbedBuilder } from "discord.js";
import type DreemyClient from "../client";
import { isFilled, lineupEntries, totalSkill, type Jogadores } from "../controllers/formationController";
import { displayName, lineupValue } from "../controllers/playersManager";
import { renderLineup } from "./lineupImage";
import { COLORS, EMOJI, brandFooter, formatMoney } from "./theme";

type Team = { timeSigla: string; timeName: string };
type Record3 = { wins: number; draws: number; losses: number };

export function teamEmbed(client: DreemyClient, team: Team, lineup: Jogadores, record: Record3, editable: boolean): EmbedBuilder {
    const positions = lineupEntries(lineup)
        .map(({ def, slot }) => `${EMOJI.arrow} ${def.label}: **${isFilled(slot) ? displayName(slot.nome) : "`vazio`"}**`)
        .join("\n");
    return new EmbedBuilder()
        .setTitle(`[${team.timeSigla}] ${team.timeName}`)
        .setColor(COLORS.neutral)
        .setDescription(positions)
        .addFields(
            { name: "Habilidade total", value: `\`${totalSkill(lineup)}\``, inline: true },
            { name: "Valor total", value: `\`${formatMoney(lineupValue(lineup))}\``, inline: true },
            { name: "Recorde (50 jogos)", value: `\`${record.wins}V ${record.draws}E ${record.losses}D\``, inline: true },
        )
        .setImage("attachment://time.png")
        .setFooter(brandFooter(client, editable ? "Use os botões para trocar jogadores" : undefined));
}

export async function teamImage(team: Team, lineup: Jogadores): Promise<AttachmentBuilder> {
    const buffer = await renderLineup(lineup, `[${team.timeSigla}] ${team.timeName}`, totalSkill(lineup));
    return new AttachmentBuilder(buffer, { name: "time.png" });
}
