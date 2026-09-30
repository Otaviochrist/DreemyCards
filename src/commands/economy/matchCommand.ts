import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChatInputCommandInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import { randomUUID } from "node:crypto";
import DreemyClient from "../../client";
import Command from "../../controllers/commandStructure";
import { collectButtons } from "../../controllers/collectorController";
import {
    emptySlotLabels,
    isFormationComplete,
    normalizeLineup,
    refreshLineup,
    totalSkill,
    type Jogadores,
} from "../../controllers/formationController";
import { chooseTeamBySkill } from "../../controllers/matchController";
import { tryLockMatch, unlockMatch } from "../../controllers/matchLock";
import { pickRandom, randomInt, weightedPick } from "../../functions/random";
import { resetCooldown } from "../../security/rateLimit";
import type { Player } from "../../types/player";
import { COLORS, MESSAGES, brandFooter, denyText, replyError } from "../../ui/theme";

const TICK_MS = 5000;
const MINUTO_INTERVALO = 45;
const MINUTO_FINAL = 90;
const MAX_LANCES_VISIVEIS = 8;
const DESAFIO_EXPIRA_MS = 60_000;

type MatchTeam = { id: string; timeName: string; timeSigla: string; lineup: Jogadores; skill: number };

const GOL_EVENTS = [
    "⚽ GOL  **[jogador]** invade a área e chuta. **[time]**",
    "⚽ GOL  **[jogador]** fica cara a cara e empurra. **[time]**",
    "⚽ GOL  **[jogador]** cabeceia no cruzamento. **[time]**",
    "⚽ GOL  **[jogador]** gira e chuta colocado. **[time]**",
    "⚽ GOL  **[jogador]** faz de bicicleta. **[time]**",
    "⚽ GOL  **[jogador]** dá chapéu no goleiro. **[time]**",
];
const FALHA_EVENTS = [
    "🧤 Defesa  **[jogador]** chuta e o goleiro pega. **[time]**",
    "Quase  **[jogador]** cruza e ninguém completa. **[time]**",
    "Quase  **[jogador]** é bloqueado na ponta. **[time]**",
    "🧤 Defesa  **[jogador]** chuta no canto. **[time]**",
    "🥅 Trave  **[jogador]** acerta a trave. **[time]**",
];
const FALTA_EVENTS = ["🟨 Falta  **[jogador]** é atingido por **[jogador]**", "🟨 Falta  **[jogador]** derruba **[jogador]**"];

/** Quem finaliza o lance: centro-avante 25%, zagueiro/meio-campo/ponta 20% cada (pesos originais). */
const SCORER_POSITIONS = ["ca", "zag", "mc", "p"] as const;
const SCORER_WEIGHTS = [25, 20, 20, 20];

const clockLabel = (minute: number) => `${minute}'`;

function recentLances(log: string[]): string {
    if (log.length <= MAX_LANCES_VISIVEIS) return log.join("\n");
    return `...\n${log.slice(-MAX_LANCES_VISIVEIS).join("\n")}`;
}

function outfield(lineup: Jogadores): Player[] {
    return [lineup.ca, ...lineup.zag, ...lineup.mc, ...lineup.p] as Player[];
}

function pickScorer(lineup: Jogadores): Player {
    const position = weightedPick(SCORER_POSITIONS, SCORER_WEIGHTS) ?? "ca";
    if (position === "ca") return lineup.ca as Player;
    return pickRandom(lineup[position] as Player[]) ?? (lineup.ca as Player);
}

/** Gera um lance, registra no log e devolve o índice do time que marcou (ou null). */
function generateEvent(teams: [MatchTeam, MatchTeam], log: string[], minute: number): 0 | 1 | null {
    const side = chooseTeamBySkill(teams[0].skill, teams[1].skill);
    const team = teams[side];
    const kind = pickRandom(["gol", "falha", "falta"] as const);
    let text: string;
    let scored: 0 | 1 | null = null;
    if (kind === "gol" || kind === "falha") {
        const template = pickRandom(kind === "gol" ? GOL_EVENTS : FALHA_EVENTS) ?? "";
        text = template.replace("[time]", team.timeName).replace("[jogador]", pickScorer(team.lineup).nome);
        if (kind === "gol") scored = side;
    } else {
        const fouled = pickRandom(outfield(team.lineup))?.nome ?? "";
        let fouler = pickRandom(outfield(teams[1 - side].lineup))?.nome ?? "";
        if (fouler === fouled) fouler = pickRandom(outfield(team.lineup))?.nome ?? fouler;
        text = (pickRandom(FALTA_EVENTS) ?? "").replace("[jogador]", fouled).replace("[jogador]", fouler);
    }
    log.push(`${clockLabel(minute)}  ${text}`);
    return scored;
}

function scoreboard(opts: {
    client: DreemyClient;
    heading: string;
    teams: [MatchTeam, MatchTeam];
    avatars: [string, string];
    goals: [number, number];
    color?: number;
    lances?: string;
    note?: string;
    footer?: string;
}): EmbedBuilder {
    const [t1, t2] = opts.teams;
    const lines = [opts.heading, `**${t1.timeName}**  vs  **${t2.timeName}**`, `${t1.skill} hab.  vs  ${t2.skill} hab.`];
    if (opts.note) lines.push(opts.note);
    const embed = new EmbedBuilder()
        .setAuthor({ name: t1.timeName, iconURL: opts.avatars[0] })
        .setTitle(`${opts.goals[0]} - ${opts.goals[1]}`)
        .setDescription(lines.join("\n"))
        .setColor(opts.color ?? COLORS.neutral)
        .setThumbnail(opts.avatars[1])
        .setFooter(brandFooter(opts.client, opts.footer));
    if (opts.lances) embed.addFields({ name: "Lances", value: opts.lances.slice(0, 1024) });
    return embed;
}

export default class extends Command {
    constructor() {
        super("match", "Jogue uma partida contra outro jogador.", ["SendMessages"]);
    }

    buildCommand() {
        this.guildOnly().addUserOption((option) => option.setName("usuario").setDescription("Quem você quer desafiar").setRequired(true));
    }

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const opponent = interaction.options.getUser("usuario", true);
        const fail = (message: string) => {
            resetCooldown("match", interaction.user.id);
            return replyError(interaction, message);
        };
        if (opponent.bot) return fail("Você não pode jogar contra um bot.");
        if (opponent.id === interaction.user.id) return fail("Você não pode jogar contra si mesmo.");

        const [user1, user2] = await Promise.all([
            client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id } }),
            client.prisma.dreemycards_users.findUnique({ where: { id: opponent.id } }),
        ]);
        if (!user1) return fail(MESSAGES.notRegistered);
        if (!user2) return fail(MESSAGES.targetNotRegistered);
        if (!isFormationComplete(user1.jogadores)) {
            return fail(
                `Sua formação está incompleta. Falta: ${emptySlotLabels(user1.jogadores).join(", ")}. Use \`/position auto\` ou \`/position set\`.`,
            );
        }
        if (!isFormationComplete(user2.jogadores)) {
            return fail(`A formação de ${opponent.username} está incompleta. Falta: ${emptySlotLabels(user2.jogadores).join(", ")}.`);
        }
        if (!tryLockMatch(user1.id, user2.id)) return fail("Um dos jogadores já está em uma partida ou tem um desafio pendente.");
        const release = () => unlockMatch(user1.id, user2.id);

        const toTeam = (user: typeof user1): MatchTeam => {
            const lineup = refreshLineup(normalizeLineup(user.jogadores), client.catalog);
            return { id: user.id, timeName: user.timeName, timeSigla: user.timeSigla, lineup, skill: totalSkill(lineup) };
        };
        const teams: [MatchTeam, MatchTeam] = [toTeam(user1), toTeam(user2)];
        const avatars: [string, string] = [
            interaction.user.displayAvatarURL({ size: 256, extension: "png" }),
            opponent.displayAvatarURL({ size: 256, extension: "png" }),
        ];
        const base = { client, teams, avatars };

        const acceptId = randomUUID();
        const rejectId = randomUUID();
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId(acceptId).setLabel("Aceitar").setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(rejectId).setLabel("Recusar").setStyle(ButtonStyle.Danger),
        );

        let message;
        try {
            const response = await interaction.reply({
                content: `${opponent}`,
                embeds: [
                    scoreboard({
                        ...base,
                        heading: "Desafio enviado",
                        goals: [0, 0],
                        note: `${opponent} precisa aceitar. Expira em ${DESAFIO_EXPIRA_MS / 1000} segundos.`,
                    }),
                ],
                components: [row],
                allowedMentions: { users: [opponent.id] },
                withResponse: true,
            });
            message = response.resource?.message;
        } catch (error) {
            release();
            throw error;
        }
        if (!message) {
            release();
            return;
        }

        const play = async () => {
            const log: string[] = [`${clockLabel(0)}  Início`];
            const goals: [number, number] = [0, 0];
            const totalEvents = randomInt(12, 16);
            let minute = 0;
            let halftimeAnnounced = false;
            let events = 0;

            const show = async (embed: EmbedBuilder) => {
                try {
                    await interaction.editReply({ content: "", components: [], embeds: [embed] });
                } catch (error) {
                    console.error("[match] não foi possível atualizar a mensagem da partida:", error);
                }
            };
            const live = () => show(scoreboard({ ...base, heading: `Ao vivo  ${clockLabel(minute)}`, goals, lances: recentLances(log) }));

            const finish = async () => {
                const winnerIndex = goals[0] === goals[1] ? null : goals[0] > goals[1] ? 0 : 1;
                log.push(`${clockLabel(MINUTO_FINAL)}  ${winnerIndex === null ? "Empate" : `Vitória  ${teams[winnerIndex].timeName}`}`);
                let savedId: string | null = null;
                try {
                    const saved = await client.prisma.dreemycards_matches.create({
                        data: {
                            challengerId: teams[0].id,
                            opponentId: teams[1].id,
                            challengerTeam: teams[0].timeName,
                            opponentTeam: teams[1].timeName,
                            challengerGoals: goals[0],
                            opponentGoals: goals[1],
                            winnerId: winnerIndex === null ? null : teams[winnerIndex].id,
                        },
                    });
                    savedId = saved.uuid;
                } catch (error) {
                    console.error("[match] não foi possível gravar o resultado da partida:", error);
                }
                await show(
                    scoreboard({
                        ...base,
                        heading: "Fim de jogo",
                        color: winnerIndex === null ? COLORS.draw : COLORS.win,
                        goals,
                        lances: recentLances(log),
                        footer: savedId ?? undefined,
                    }),
                );
            };

            const tick = async (): Promise<void> => {
                const next = minute + randomInt(6, 15);
                if (!halftimeAnnounced && next >= MINUTO_INTERVALO) {
                    halftimeAnnounced = true;
                    minute = MINUTO_INTERVALO;
                    log.push(`${clockLabel(minute)}  Intervalo`, `${clockLabel(minute)}  Segundo tempo`);
                } else {
                    minute = Math.min(next, MINUTO_FINAL);
                    if (minute >= MINUTO_FINAL) return finish();
                    if (events < totalEvents) {
                        const scored = generateEvent(teams, log, minute);
                        if (scored !== null) goals[scored] += 1;
                        events += 1;
                    }
                }
                await live();
                await new Promise((resolve) => setTimeout(resolve, TICK_MS));
                return tick();
            };

            try {
                await show(scoreboard({ ...base, heading: "A bola vai rolar", goals }));
                await new Promise((resolve) => setTimeout(resolve, TICK_MS));
                await live();
                await new Promise((resolve) => setTimeout(resolve, TICK_MS));
                await tick();
            } catch (error) {
                console.error("[match] falha durante a partida:", error);
            } finally {
                release();
            }
        };

        collectButtons({
            client,
            message,
            allowedUserIds: [user1.id, user2.id],
            customIds: [acceptId, rejectId],
            time: DESAFIO_EXPIRA_MS,
            multiple: true,
            onCollect: async (button, handle) => {
                if (button.customId === acceptId && button.user.id !== user2.id) {
                    await button.followUp({ content: denyText("Só quem foi desafiado pode aceitar."), flags: MessageFlags.Ephemeral });
                    return;
                }
                handle.stop(button.customId === acceptId ? "accepted" : "rejected");
                if (button.customId === rejectId) {
                    release();
                    const who = button.user.id === user1.id ? "cancelado" : "recusado";
                    await interaction.editReply({ content: `Desafio ${who}.`, embeds: [], components: [] });
                    return;
                }
                void play();
            },
            onEnd: async (_collected, reason) => {
                if (reason === "accepted" || reason === "rejected") return;
                release();
                await interaction.editReply({
                    content: denyText(reason === "time" ? "O desafio expirou." : "O desafio foi cancelado."),
                    components: [],
                });
            },
        });
    }
}
