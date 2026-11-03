import { ActionRowBuilder, EmbedBuilder, UserSelectMenuBuilder, type User } from "discord.js";
import type { Career, CareerLine } from "../competitions/career";
import { FICHA_HUB_COLOR } from "./sheetUi";

const MAX_SEASONS = 10;

export function careerPercent(made: number, attempts: number): string {
    if (!attempts) return "— (0/0)";
    return `${Math.round((made * 100) / attempts)}% (${made}/${attempts})`;
}

function perGame(value: number, games: number): string {
    return games ? (value / games).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0,00";
}

function summaryLines(line: CareerLine): string[] {
    const rows = [
        `> **Jogos:** ${line.games} · ${line.wins}V ${line.draws}E ${line.losses}D`,
        `> **Gols:** ${line.goals} · **Assistências:** ${line.assists}`,
        `> **Participações em gol por jogo:** ${perGame(line.goals + line.assists, line.games)}`,
        `> **Precisão de passe:** ${careerPercent(line.completedPasses, line.passes)}`,
        `> **Conversão:** ${careerPercent(line.goals, line.shots)}`,
        `> **Dribles vencidos:** ${careerPercent(line.wonDribbles, line.dribbles)}`,
        `> **Desarmes certos:** ${careerPercent(line.wonTackles, line.tackles)}`,
    ];
    if (line.goalkeeper || line.shotsFaced) rows.push(`> **Defesas (goleiro):** ${careerPercent(line.saves, line.shotsFaced)}`);
    if (line.defensive) rows.push(`> **Jogos sem sofrer gol:** ${line.cleanSheets}`);
    return rows;
}

export function careerEmbed(user: Pick<User, "username" | "displayAvatarURL">, career: Career): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setColor(FICHA_HUB_COLOR)
        .setAuthor({ name: `Carreira · ${user.username}`, iconURL: user.displayAvatarURL() })
        .setFooter({ text: "Somente jogos oficiais de competição · W.O. e disputa de pênaltis não contam" });
    if (!career.total.games)
        return embed.setDescription(
            "> *Nenhum jogo oficial disputado ainda. As estatísticas aparecem após a primeira partida de competição.*",
        );
    embed.setDescription(["**Total da carreira**", ...summaryLines(career.total)].join("\n"));
    for (const season of career.seasons.slice(0, MAX_SEASONS)) {
        const l = season.line;
        embed.addFields({
            name: `${season.name} · ${season.season}`.slice(0, 256),
            value: [
                `${l.games} J · ${l.wins}V ${l.draws}E ${l.losses}D · ${l.goals} G · ${l.assists} A`,
                `Passe ${careerPercent(l.completedPasses, l.passes)} · Conversão ${careerPercent(l.goals, l.shots)}`,
                `Dribles ${careerPercent(l.wonDribbles, l.dribbles)} · Desarmes ${careerPercent(l.wonTackles, l.tackles)}`,
                ...(l.goalkeeper || l.shotsFaced ? [`Defesas ${careerPercent(l.saves, l.shotsFaced)}`] : []),
                ...(l.defensive ? [`Sem sofrer gol: ${l.cleanSheets}`] : []),
            ]
                .join("\n")
                .slice(0, 1024),
        });
    }
    if (career.seasons.length > MAX_SEASONS) embed.addFields({ name: "Temporadas anteriores", value: "Incluídas no total acima." });
    return embed;
}

export function careerUserSelect(customId: string): ActionRowBuilder<UserSelectMenuBuilder> {
    return new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
        new UserSelectMenuBuilder().setCustomId(customId).setPlaceholder("Ver a carreira de outro jogador").setMinValues(1).setMaxValues(1),
    );
}
