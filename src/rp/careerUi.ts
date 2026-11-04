import { escapeMarkdown, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, UserSelectMenuBuilder, type User } from "discord.js";
import { emptyCareerLine } from "../competitions/career";
import type { Career, CareerLine } from "../competitions/career";
import { RP_POSITION_LABEL, type RpPosition } from "../config/rp";
import { FICHA_LOOK_BUTTON } from "./sheetLook";
import { FICHA_HUB_COLOR } from "./sheetUi";

export type CareerPage = string | null;
export type CareerNavigationIds = { newer: string; total: string; older: string };

export function careerYears(career: Career): string[] {
    return [...new Set(career.seasons.map((season) => season.season))].sort((a, b) => b.localeCompare(a, "pt-BR", { numeric: true }));
}

export function careerNavigation(
    career: Career,
    page: CareerPage,
    ids: CareerNavigationIds,
    showVisual = false,
): ActionRowBuilder<ButtonBuilder> {
    const years = careerYears(career);
    const index = page === null ? -1 : years.indexOf(page);
    const row = new ActionRowBuilder<ButtonBuilder>();
    row.addComponents(
        new ButtonBuilder()
            .setCustomId(ids.total)
            .setLabel(page === null ? "Temporada atual" : "Total")
            .setStyle(ButtonStyle.Primary)
            .setDisabled(!years.length),
    );
    if (index > 0) row.addComponents(new ButtonBuilder().setCustomId(ids.newer).setLabel("←").setStyle(ButtonStyle.Secondary));
    if (showVisual)
        row.addComponents(new ButtonBuilder().setCustomId(FICHA_LOOK_BUTTON).setLabel("Visual").setStyle(ButtonStyle.Secondary));
    if (index >= 0 && index < years.length - 1)
        row.addComponents(new ButtonBuilder().setCustomId(ids.older).setLabel("→").setStyle(ButtonStyle.Secondary));
    return row;
}

export function careerPercent(made: number, attempts: number): string {
    if (!attempts) return "— (0/0)";
    return `${Math.round((made * 100) / attempts)}% (${made}/${attempts})`;
}

function perGame(value: number, games: number): string {
    return games ? (value / games).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0,00";
}

function summaryLines(line: CareerLine, positions: string[]): string[] {
    const roles = new Set(positions);
    const unknown = !roles.size;
    const attacking = unknown || roles.has("p") || roles.has("ca");
    const rows = [
        `> **Jogos:** ${line.games} · ${line.wins}V ${line.draws}E ${line.losses}D`,
        `> **Gols:** ${line.goals} · **Assistências:** ${line.assists}`,
    ];
    if (attacking) {
        rows.push(`> **Gols por jogo:** ${perGame(line.goals, line.games)}`);
        rows.push(`> **Participações em gol por jogo:** ${perGame(line.goals + line.assists, line.games)}`);
    }
    if (attacking || roles.has("mc")) rows.push(`> **Precisão de passe:** ${careerPercent(line.completedPasses, line.passes)}`);
    if (attacking) {
        rows.push(`> **Conversão:** ${careerPercent(line.goals, line.shots)}`);
        rows.push(`> **Dribles vencidos:** ${careerPercent(line.wonDribbles, line.dribbles)}`);
    }
    if (unknown || roles.has("zag")) rows.push(`> **Desarmes certos:** ${careerPercent(line.wonTackles, line.tackles)}`);
    if (roles.has("gk") || (unknown && (line.goalkeeper || line.shotsFaced)))
        rows.push(`> **Defesas (goleiro):** ${careerPercent(line.saves, line.shotsFaced)}`);
    if (roles.has("gk") || roles.has("zag") || (unknown && line.defensive)) rows.push(`> **Jogos sem sofrer gol:** ${line.cleanSheets}`);
    return rows;
}

export function careerEmbed(
    user: Pick<User, "username" | "displayAvatarURL">,
    career: Career,
    page: CareerPage = careerYears(career)[0] ?? null,
    clubLabel: (name: string) => string = (name) => name,
): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setColor(career.identity?.look?.embedColor ?? FICHA_HUB_COLOR)
        .setFooter({ text: "Carreira · Jogos oficiais" });
    if (career.identity?.look?.bannerUrl) embed.setImage(career.identity.look.bannerUrl);

    const line = page === null ? career.total : emptyCareerLine();
    if (page !== null) {
        for (const season of career.seasons.filter((season) => season.season === page)) {
            for (const key of Object.keys(line) as (keyof CareerLine)[]) {
                if (key === "defensive" || key === "goalkeeper") line[key] ||= season.line[key];
                else line[key] += season.line[key];
            }
        }
    }
    const seasons = career.seasons.filter((season) => page === null || season.season === page);
    const positions = [...new Set(seasons.flatMap((s) => s.positions ?? []))];
    const position = page === null || page === careerYears(career)[0] ? (career.identity?.position ?? positions[0]) : positions[0];
    const clubs = [...new Set(seasons.flatMap((s) => s.clubs ?? []))];
    const currentPage = page === null || page === careerYears(career)[0];
    const heroClubs = currentPage ? [career.identity?.club ?? "Sem clube"] : clubs;
    const identity = [
        escapeMarkdown(career.identity?.name ?? user.username),
        position ? (RP_POSITION_LABEL[position as RpPosition] ?? position) : null,
        heroClubs.map((name) => escapeMarkdown(name)).join("/"),
    ]
        .filter(Boolean)
        .join(" · ");
    embed.setTitle(identity.slice(0, 256));
    if (!career.total.games)
        return embed.setDescription(
            [career.identity?.nationality ? `> **Nacionalidade:** ${career.identity.nationality}` : "", "Nenhum jogo oficial disputado."]
                .filter(Boolean)
                .join("\n"),
        );
    embed.setDescription(
        [
            page === null ? "**Total da carreira**" : `**Temporada ${page}**`,
            career.identity?.nationality ? `> **Nacionalidade:** ${career.identity.nationality}` : "",
            clubs.length ? `> **${clubs.length === 1 ? "Time jogado" : "Times jogados"}:** ${clubs.map(clubLabel).join("/")}` : "",
            "",
            ...summaryLines(line, positions.length ? positions : position ? [position] : []),
        ]
            .filter((row) => row !== "")
            .join("\n"),
    );
    const titles = seasons.filter((s) => s.champion).map((s) => `🏆 **${s.name}** · ${s.season} · ${clubLabel(s.champion!)}`);
    embed.addFields({
        name: "Títulos",
        value: titles.length ? titles.join("\n").slice(0, 1024) : "—",
    });
    return embed;
}

export function careerUserSelect(customId: string): ActionRowBuilder<UserSelectMenuBuilder> {
    return new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
        new UserSelectMenuBuilder().setCustomId(customId).setPlaceholder("Ver a carreira de outro jogador").setMinValues(1).setMaxValues(1),
    );
}
