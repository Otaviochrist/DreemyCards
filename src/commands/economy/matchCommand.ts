import { EmbedBuilder, ChatInputCommandInteraction, ButtonBuilder, ActionRowBuilder, ButtonStyle, ButtonInteraction } from 'discord.js';
import DreemyClient from '../../client';
import { randomUUID as uuid } from 'crypto';
import Command from '../../controllers/commandStructure';
import { ButtonCollector } from '../../controllers/collectorController';
import { isFormationComplete, emptySlotLabels } from '../../controllers/formationController';
import { chooseTeamBySkill } from '../../controllers/matchController';
import { tryLockMatch, unlockMatch } from '../../controllers/matchLock';


/**
 * Agenda um passo da partida sem deixar promessa rejeitada solta: um editReply
 * que falha (mensagem apagada, token de interacao expirado) derrubava o Node.
 */
const TICK_MS = 5000;
const MINUTO_INTERVALO = 45;
const MINUTO_FINAL = 90;
const MAX_LANCE_VISIVEIS = 8;
const MATCH_ACCENT = 0x6C5CE7;
const MATCH_WIN = 0xC4A35A;
const MATCH_DRAW = 0x8B9199;
const MATCH_FOOTER = "DreemyCards";

type MatchTeam = { timeName: string; timeSigla: string; id: string };

function minutosAteProximoLance(): number {
  return Math.floor(Math.random() * (15 - 6 + 1)) + 6;
}

function scheduleMatchStep(delayMs: number, step: () => Promise<void>): void {
  setTimeout(() => {
    void step().catch((error: unknown) => {
      console.error("[match] falha num passo agendado da partida:", error);
    });
  }, delayMs);
}

function clockLabel(minute: number): string {
  return `${minute}'`;
}

function recentLances(log: string[]): string {
  if (log.length <= MAX_LANCE_VISIVEIS) return log.join("\n");
  return `...\n${log.slice(-MAX_LANCE_VISIVEIS).join("\n")}`;
}

function buildScoreboardEmbed(opts: {
  heading: string;
  color?: number;
  team1: MatchTeam;
  team2: MatchTeam;
  avatar1: string;
  avatar2: string;
  skill1: number;
  skill2: number;
  gols1: number;
  gols2: number;
  lances?: string;
  note?: string;
  footerIcon?: string;
  footer?: string;
}): EmbedBuilder {
  const lines = [
    opts.heading,
    `**${opts.team1.timeName}**  vs  **${opts.team2.timeName}**`,
    `${opts.skill1} hab.  vs  ${opts.skill2} hab.`,
  ];
  if (opts.note) lines.push(opts.note);
  const embed = new EmbedBuilder()
    .setAuthor({ name: opts.team1.timeName, iconURL: opts.avatar1 })
    .setTitle(`${opts.gols1} - ${opts.gols2}`)
    .setDescription(lines.join("\n"))
    .setColor(opts.color ?? MATCH_ACCENT)
    .setThumbnail(opts.avatar2)
    .setFooter({
      text: opts.footer ?? MATCH_FOOTER,
      iconURL: opts.footerIcon,
    });
  if (opts.lances) {
    embed.addFields({ name: "Lances", value: opts.lances.slice(0, 1024) });
  }
  return embed;
}

export default class extends Command {
    constructor() {super('match','Jogue uma partida com outro jogador.',['SendMessages']);
  };
    buildCommand() {
        this.builder
            .setDMPermission(false)
            .addUserOption((option) => option
            .setName("usuario").setDescription("Mencione um usuário para jogar uma partida.").setRequired(true))
    };

    async verifyTeamFormation(findUser: any) {
        return isFormationComplete(findUser.jogadores) ? "PASSED" : "INCOMPLETE";
      };

      async calculateTeamHabilities(findUser: any) {
        let total_habilities = 0;
        let habilities = { "gol": 0, "ca": 0, "p": [0, 0], "mc": [0, 0, 0], "zag": [0, 0, 0, 0]};
        total_habilities += parseInt(findUser.jogadores.gol.habilidade); habilities.gol = parseInt(findUser.jogadores.gol.habilidade);
        total_habilities += parseInt(findUser.jogadores.ca.habilidade); habilities.ca = parseInt(findUser.jogadores.ca.habilidade);
        for(var i = 0; i < findUser.jogadores.p.length; i++) { total_habilities += parseInt(findUser.jogadores.p[i].habilidade); habilities.p[i] = parseInt(findUser.jogadores.p[i].habilidade) };
        for(var i = 0; i < findUser.jogadores.mc.length; i++) { total_habilities += parseInt(findUser.jogadores.mc[i].habilidade); habilities.mc[i] = parseInt(findUser.jogadores.mc[i].habilidade) };
        for(var i = 0; i < findUser.jogadores.zag.length; i++) { total_habilities += parseInt(findUser.jogadores.zag[i].habilidade); habilities.zag[i] = parseInt(findUser.jogadores.zag[i].habilidade)};
        return { habilities, total_habilities };
      };

      randomizePositions(positions: Array<string>,chances: Array<number>) {
        var arrayShuffle = function (array) {
          for (var i = 0, length = array.length, swap = 0, temp = "";i < length;i++) {
            swap = Math.floor(Math.random() * (i + 1));
            temp = array[swap];
            array[swap] = array[i];
            array[i] = temp;
          };
          return array;
        };
        var percentageChance = function (values, chances) {
          for (var i = 0, pool = []; i < chances.length; i++) {
            for (var i2 = 0; i2 < chances[i]; i2++) {
              pool.push(i);
            }
          }
          return values[arrayShuffle(pool)["0"]];
        };
        const randomize = percentageChance(positions, chances);
        return randomize;
      }

      generateEventsForMatch(): number {
        return Math.floor(Math.random() * (16 - 12 + 1)) + 12;
      };

    async generateRandomEvent(find_duelist1, find_duelist2, habilities_duelist1, habilities_duelist2, events, eventsLog, time) {
      const dxx = [find_duelist1, find_duelist2];
      const eventsp = ["gol", "falha", "falta"];
      const players_chances: Array<number> = [25, 20, 20, 20];
      // const players_chances: Array<number> = [100, 0, 0, 0];
      const player_chances_complement: Array<string> = ["centro_avante", "zagueiro", "meio_campo", "ponta"];
      const chooseRandomTeamForAction = chooseTeamBySkill(
        habilities_duelist1.total_habilities,
        habilities_duelist2.total_habilities,
      );
      const chooseRandomEvent = Math.floor(Math.random() * eventsp.length);
      var choosedPosition = await this.randomizePositions(player_chances_complement, players_chances);
      const eventType = eventsp[chooseRandomEvent];
      const pickOutfieldName = (team: any): string => {
        const pool = [team.jogadores.ca, ...team.jogadores.zag, ...team.jogadores.mc, ...team.jogadores.p];
        return pool[Math.floor(Math.random() * pool.length)].nome;
      };
      let x;
      /** Indice do time que marcou (0 = duelista 1, 1 = duelista 2) ou null se o lance nao virou gol. */
      let scoringTeamIndex: 0 | 1 | null = null;
      switch(eventType) {
        case "gol":
          scoringTeamIndex = chooseRandomTeamForAction === 0 ? 0 : 1;
          const scorerPosition = choosedPosition;
          const golEvent = events.gols_events[Math.floor(Math.random() * events.gols_events.length)];
          const replaceTeamG = golEvent.replace("[time]", dxx[chooseRandomTeamForAction].timeName);
          var resolvedG;
          if(scorerPosition === "centro_avante") { 
            resolvedG = replaceTeamG.replace("[jogador]", dxx[chooseRandomTeamForAction].jogadores.ca.nome);
          };
          if(scorerPosition === "zagueiro") {
            let y = Math.floor(Math.random() * dxx[chooseRandomTeamForAction].jogadores.zag.length);
            resolvedG = replaceTeamG.replace("[jogador]", dxx[chooseRandomTeamForAction].jogadores.zag[y].nome);
          };
          if(scorerPosition === "meio_campo") {
            let y = Math.floor(Math.random() * dxx[chooseRandomTeamForAction].jogadores.mc.length);
            resolvedG = replaceTeamG.replace("[jogador]", dxx[chooseRandomTeamForAction].jogadores.mc[y].nome);
          };
          if(scorerPosition === "ponta") {
            let y = Math.floor(Math.random() * dxx[chooseRandomTeamForAction].jogadores.p.length);
            resolvedG = replaceTeamG.replace("[jogador]", dxx[chooseRandomTeamForAction].jogadores.p[y].nome);
          };
          x = resolvedG;
          break;
      case "falha":
          const falhaEvent = events.falhas_events[Math.floor(Math.random() * events.falhas_events.length)];
          const replaceTeamF = falhaEvent.replace("[time]", dxx[chooseRandomTeamForAction].timeName);
          const scorerPositionF = choosedPosition;
          let resolvedF;

          if(scorerPositionF === "centro_avante") { 
            resolvedF = replaceTeamF.replace("[jogador]", dxx[chooseRandomTeamForAction].jogadores.ca.nome);
          };
          if(scorerPositionF === "zagueiro") {
            let y = Math.floor(Math.random() * dxx[chooseRandomTeamForAction].jogadores.zag.length);
            resolvedF = replaceTeamF.replace("[jogador]", dxx[chooseRandomTeamForAction].jogadores.zag[y].nome);
          };
          if(scorerPositionF === "meio_campo") {
            let y = Math.floor(Math.random() * dxx[chooseRandomTeamForAction].jogadores.mc.length);
            resolvedF = replaceTeamF.replace("[jogador]", dxx[chooseRandomTeamForAction].jogadores.mc[y].nome);
          };
          if(scorerPositionF === "ponta") {
            let y = Math.floor(Math.random() * dxx[chooseRandomTeamForAction].jogadores.p.length);
            resolvedF = replaceTeamF.replace("[jogador]", dxx[chooseRandomTeamForAction].jogadores.p[y].nome);
          };

          x = resolvedF;
          break;
      case "falta":
          const faultEvent = events.fault_events[Math.floor(Math.random() * events.fault_events.length)];
          const fouled = pickOutfieldName(dxx[chooseRandomTeamForAction]);
          const foulerTeam = dxx[1 - chooseRandomTeamForAction];
          let fouler = pickOutfieldName(foulerTeam);
          if (fouler === fouled) {
            fouler = pickOutfieldName(dxx[chooseRandomTeamForAction]);
          }
          x = faultEvent.replace("[jogador]", fouled).replace("[jogador]", fouler);
          break;
      }
      eventsLog.push(`${clockLabel(time)}  ${x}`);
      return scoringTeamIndex;
    };  

    async handleExecution(client: DreemyClient, interaction: ChatInputCommandInteraction) {
        const mentionedUser = interaction.options.getUser("usuario", true);
        await interaction.deferReply({ ephemeral: false });
        if(mentionedUser.bot) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não pode jogar com um bot.**`});
        if(mentionedUser.id === interaction.user.id) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Você não pode jogar com si mesmo!**`});
        const find_duelist1: any = await client.prisma.dreemycards_users.findUnique({ where: { id: interaction.user.id }});
        const find_duelist2: any = await client.prisma.dreemycards_users.findUnique({ where: { id: mentionedUser.id }});
        if(!find_duelist1) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você precisa criar um time utilizando \`/registrar\`.**` });
        if(!find_duelist2) return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Este usuário não possui um time cadastrado.**` });
        const verifyFormation_duelist1 = await this.verifyTeamFormation(find_duelist1);
        const verifyFormation_duelist2 = await this.verifyTeamFormation(find_duelist2);
        if(verifyFormation_duelist1 === "INCOMPLETE") {
            const vagas = emptySlotLabels(find_duelist1.jogadores).join(", ");
            return interaction.editReply({ content: `<:Negado:1023390188782751836> | **A tua formação está incompleta.** Falta: ${vagas}. Usa \`/position set\` e \`/time\`.` });
        }
        if(verifyFormation_duelist2 === "INCOMPLETE") {
            const vagas = emptySlotLabels(find_duelist2.jogadores).join(", ");
            return interaction.editReply({ content: `<:Negado:1023390188782751836> | **A formação de ${mentionedUser} está incompleta.** Falta: ${vagas}.` });
        }
        if (!tryLockMatch(find_duelist1.id, find_duelist2.id)) {
            return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Um dos jogadores já está em uma partida ou tem um desafio pendente.**` });
        }
        const releaseMatch = () => unlockMatch(find_duelist1.id, find_duelist2.id);
        const habilities_duelist1 = await this.calculateTeamHabilities(find_duelist1);
        const habilities_duelist2 = await this.calculateTeamHabilities(find_duelist2);
        const totalEventsForThisMatch = this.generateEventsForMatch();
        
        const normal_events = [
          `Início`,
          `Segundo tempo`,
          `Intervalo`,
        ];

        const gols_events = [
          "⚽ GOL  **[jogador]** invade a área e chuta. **[time]**",
          "⚽ GOL  **[jogador]** fica cara a cara e empurra. **[time]**",
          "⚽ GOL  **[jogador]** cabeceia no cruzamento. **[time]**",
          "⚽ GOL  **[jogador]** gira e chuta colocado. **[time]**",
          "⚽ GOL  **[jogador]** faz de bicicleta. **[time]**",
          "⚽ GOL  **[jogador]** dá chapéu no goleiro. **[time]**",
        ];

        const falhas_events = [
          "🧤 Defesa  **[jogador]** chuta e o goleiro pega. **[time]**",
          "Quase  **[jogador]** cruza e ninguém completa. **[time]**",
          "Quase  **[jogador]** é bloqueado na ponta. **[time]**",
          "🧤 Defesa  **[jogador]** chuta no canto. **[time]**",
          "🥅 Trave  **[jogador]** acerta a trave. **[time]**",
        ];

        const fault_events = [
          "🟨 Falta  **[jogador]** é atingido por **[jogador]**",
          "🟨 Falta  **[jogador]** derruba **[jogador]**",
        ];

        // TODO(teste): volta a false para exigir o botao "Aceitar Duelo".
        const SKIP_ACCEPT_DUEL_FOR_TEST = true;

        const avatar1 = interaction.user.displayAvatarURL({ size: 256, extension: "png" });
        const avatar2 = mentionedUser.displayAvatarURL({ size: 256, extension: "png" });
        const footerIcon = client.user?.displayAvatarURL({ size: 128, extension: "png" });
        const scoreboardBase = {
          team1: find_duelist1,
          team2: find_duelist2,
          avatar1,
          avatar2,
          footerIcon,
          skill1: habilities_duelist1.total_habilities,
          skill2: habilities_duelist2.total_habilities,
        };

        const awaitingResponseForMatchEmbed = buildScoreboardEmbed({
          ...scoreboardBase,
          heading: "Desafio enviado",
          gols1: 0,
          gols2: 0,
          note: `${mentionedUser} precisa aceitar. Expira em 60 segundos.`,
        });
    
        const generateButtonID_1 = uuid();
        const generateButtonID_reject = uuid();
        const generateButtonID_1Button = new ButtonBuilder().setCustomId(generateButtonID_1).setLabel("Aceitar").setStyle(ButtonStyle.Success);
        const rejectButton = new ButtonBuilder().setCustomId(generateButtonID_reject).setLabel("Recusar").setStyle(ButtonStyle.Danger);
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(generateButtonID_1Button, rejectButton);
        if (!SKIP_ACCEPT_DUEL_FOR_TEST) {
        try {
          await interaction.editReply({ content: `${mentionedUser}`, embeds: [awaitingResponseForMatchEmbed], components: [row]});
        } catch (error) {
          releaseMatch();
          throw error;
        }
        }
        const buttonFilter = (buttonInteraction: ButtonInteraction) =>
          buttonInteraction.customId === generateButtonID_1 || buttonInteraction.customId === generateButtonID_reject;
        const buttonCollector = new ButtonCollector(interaction as unknown as ButtonInteraction, buttonFilter, client);

        const startMatch = async () => { 
          const eventsLog: string[] = [`${clockLabel(0)}  ${normal_events[0]}`];
          // Estado desta partida. Fica no callback e nao na classe, senao duas
          // partidas simultaneas partilhariam o placar e o relogio.
          let goalsDuelist1 = 0;
          let goalsDuelist2 = 0;
          let timeElapsed = 0;
          let intervaloAnunciado = false;
          let eventosGerados = 0;

          const updateEmbed = async (timeElapsed: number, golsTime1: number, golsTime2: number) => {
            const embed = buildScoreboardEmbed({
              ...scoreboardBase,
              heading: `Ao vivo  ${clockLabel(timeElapsed)}`,
              gols1: golsTime1,
              gols2: golsTime2,
              lances: recentLances(eventsLog),
            });
      
            try {
              await interaction.editReply({ content: "", components: [], embeds: [embed] });
            } catch (error) {
              console.error("[match] nao foi possivel atualizar a mensagem da partida:", error);
            }
          };

          const updateMatch = async(): Promise<void> => {
            try {
            const proximoMinuto = timeElapsed + minutosAteProximoLance();

            if (!intervaloAnunciado && proximoMinuto >= MINUTO_INTERVALO) {
              intervaloAnunciado = true;
              timeElapsed = MINUTO_INTERVALO;
              eventsLog.push(`${clockLabel(MINUTO_INTERVALO)}  ${normal_events[2]}`);
              eventsLog.push(`${clockLabel(MINUTO_INTERVALO)}  ${normal_events[1]}`);
              await updateEmbed(timeElapsed, goalsDuelist1, goalsDuelist2);
              scheduleMatchStep(TICK_MS, () => updateMatch());
              return;
            }

            timeElapsed = Math.min(proximoMinuto, MINUTO_FINAL);

            if (timeElapsed >= MINUTO_FINAL) {
              let victoryAnnouncement = "";
              let finalColor = MATCH_DRAW;
              if (goalsDuelist1 > goalsDuelist2) {
                victoryAnnouncement = `Vitória  ${find_duelist1.timeName}`;
                finalColor = MATCH_WIN;
              } else if (goalsDuelist2 > goalsDuelist1) {
                victoryAnnouncement = `Vitória  ${find_duelist2.timeName}`;
                finalColor = MATCH_WIN;
              } else {
                victoryAnnouncement = `Empate`;
              }

              eventsLog.push(`${clockLabel(MINUTO_FINAL)}  ${victoryAnnouncement}`);
              let savedMatchId: string | null = null;
              try {
                const savedMatch = await client.prisma.dreemycards_matches.create({
                  data: {
                    challengerId: find_duelist1.id,
                    opponentId: find_duelist2.id,
                    challengerTeam: find_duelist1.timeName,
                    opponentTeam: find_duelist2.timeName,
                    challengerGoals: goalsDuelist1,
                    opponentGoals: goalsDuelist2,
                    winnerId:
                      goalsDuelist1 > goalsDuelist2
                        ? find_duelist1.id
                        : goalsDuelist2 > goalsDuelist1
                          ? find_duelist2.id
                          : null,
                  },
                });
                savedMatchId = savedMatch.uuid;
              } catch (error) {
                console.error("[match] nao foi possivel gravar o resultado da partida:", error);
              }
              const embed = buildScoreboardEmbed({
                ...scoreboardBase,
                heading: "Fim de jogo",
                color: finalColor,
                gols1: goalsDuelist1,
                gols2: goalsDuelist2,
                lances: recentLances(eventsLog),
                footer: savedMatchId ? `${MATCH_FOOTER}  ${savedMatchId}` : MATCH_FOOTER,
              });
              try {
                await interaction.editReply({ content: "", components: [], embeds: [embed] });
              } catch (error) {
                console.error("[match] nao foi possivel atualizar a mensagem da partida:", error);
              }
              releaseMatch();
              return;
            }

            if (eventosGerados < totalEventsForThisMatch) {
              const scoringTeamIndex = await this.generateRandomEvent(find_duelist1, find_duelist2, habilities_duelist1, habilities_duelist2, { falhas_events: falhas_events, gols_events: gols_events, fault_events: fault_events}, eventsLog, timeElapsed)
              if (scoringTeamIndex === 0) goalsDuelist1 += 1;
              if (scoringTeamIndex === 1) goalsDuelist2 += 1;
              eventosGerados += 1;
            }
            await updateEmbed(timeElapsed, goalsDuelist1, goalsDuelist2);
            scheduleMatchStep(TICK_MS, () => updateMatch());
            } catch (error) {
              console.error("[match] falha num tick da partida:", error);
              releaseMatch();
            }
          };

          const matchStartedEmbed = buildScoreboardEmbed({
            ...scoreboardBase,
            heading: "A bola vai rolar",
            gols1: 0,
            gols2: 0,
          });
          try {
            await interaction.editReply({ content: "", components: [], embeds: [matchStartedEmbed]})
          } catch (error) {
            console.error("[match] nao foi possivel anunciar o inicio da partida:", error);
            releaseMatch();
            return;
          }

          scheduleMatchStep(TICK_MS, async () => {
            await updateEmbed(0, 0, 0);
            scheduleMatchStep(TICK_MS, () => updateMatch());
          });
        };

        if (SKIP_ACCEPT_DUEL_FOR_TEST) {
          await startMatch();
          return;
        }

        buttonCollector.createCollector(find_duelist2.id, async (_user, buttonInteraction: ButtonInteraction) => {
          if (buttonInteraction.customId === generateButtonID_reject) {
            releaseMatch();
            try {
              await interaction.editReply({
                content: `Partida recusada.`,
                components: [],
                embeds: [],
              });
            } catch (error) {
              console.error("[match] nao foi possivel anunciar a recusa:", error);
            }
            return;
          }
          await startMatch();
        }, {
          onEnd: async (_collected, reason: string) => {
            if (reason !== "time") return;
            releaseMatch();
            try {
              await interaction.editReply({
                content: `<:Negado:1023390188782751836> | **O desafio expirou.**`,
                components: [],
              });
            } catch (error) {
              console.error("[match] nao foi possivel remover o botao apos expirar:", error);
            }
          },
        });
      };
};