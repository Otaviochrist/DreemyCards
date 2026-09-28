import { EmbedBuilder, ChatInputCommandInteraction, ButtonBuilder, ActionRowBuilder, ButtonStyle, ButtonInteraction, User } from 'discord.js';
import DreemyClient from '../../client';
import { randomUUID as uuid } from 'crypto';
import Command from '../../controllers/commandStructure';
import { ButtonCollector } from '../../controllers/collectorController';
import { isFormationComplete } from '../../controllers/formationController';
import { chooseTeamBySkill } from '../../controllers/matchController';
import { tryLockMatch, unlockMatch } from '../../controllers/matchLock';


/**
 * Agenda um passo da partida sem deixar promessa rejeitada solta: um editReply
 * que falha (mensagem apagada, token de interacao expirado) derrubava o Node.
 */
const TICK_MS = 5000;
const MINUTO_INTERVALO = 45;
const MINUTO_FINAL = 90;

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
      eventsLog.push(`**${time}"** ${x}\n`);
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
        if(verifyFormation_duelist1 === "INCOMPLETE") return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, você está com a formação incompleta.**` });
        if(verifyFormation_duelist2 === "INCOMPLETE") return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Não foi possível concluir a execução deste comando, o usuário desafiado não possui uma formação completa.**` });
        if (!tryLockMatch(find_duelist1.id, find_duelist2.id)) {
            return interaction.editReply({ content: `<:Negado:1023390188782751836> | **Um dos jogadores já está em uma partida ou tem um desafio pendente.**` });
        }
        const releaseMatch = () => unlockMatch(find_duelist1.id, find_duelist2.id);
        const habilities_duelist1 = await this.calculateTeamHabilities(find_duelist1);
        const habilities_duelist2 = await this.calculateTeamHabilities(find_duelist2);
        const totalEventsForThisMatch = this.generateEventsForMatch();
        
        const normal_events = [
          `⌛ Começa o jogo entre ${find_duelist1.timeName} e ${find_duelist2.timeName}!\n`,
          "⏳ Juiz autoriza o início do segundo tempo!\n",
          "⏳ Intervalo.\n",
          `🏆 Fim de jogo! ${find_duelist1.timeName} derrota ${find_duelist2.timeName}\n`,
          `🎲 Fim de jogo! Empate entre ${find_duelist1.timeName} e ${find_duelist2.timeName}\n`,
        ];

        const gols_events = [
          "﹒₊˚𓂃꒰･:soccer:･꒱ -   **GOOOOOOOOLL**\n `↳` **[jogador]** *invade a entrada da área e chuta para o fundo das redes!! Gol do* **[time]**\n ",
          "﹒₊˚𓂃꒰･:soccer:･꒱ -   **GOOOOOOOOLL**\n `↳` **[jogador]** *recebe um lançamento, sai cara a cara com o goleiro, dribla ele e só empurra para o gol! Gol do* **[time]**\n ",
          "﹒₊˚𓂃꒰･:soccer:･꒱ -   **GOOOOOOOOLL**\n `↳` **[jogador]** *avançou pela lateral, dominou a bola e chutou no limite do campo fazendo um gol olímpico! Gol do* **[time]**\n ",
          "﹒₊˚𓂃꒰･:soccer:･꒱ -   **GOOOOOOOOLL**\n `↳` **[jogador]** *recebe um cruzamento na cabeça e pula mais alto que todos, dando um belo cabeceio para o fundo do gol! Gol do* **[time]**\n ",
          "﹒₊˚𓂃꒰･:soccer:･꒱ -   **GOOOOOOOOLL**\n `↳` **[jogador]** *girou para afastar a zaga e, de lá, encontrou uma chance perfeita para chutar colocado e conseguiu fazer o gol! Gol do* **[time]**\n ",
          "﹒₊˚𓂃꒰･:soccer:･꒱ -   **GOOOOOOOOLL**\n `↳` **[jogador]** *avançou pela lateral, dominou a bola e chutou no limite do campo fazendo um gol olímpico! Gol do* **[time]**\n ",
          "﹒₊˚𓂃꒰･:soccer:･꒱ -   **GOOOOOOOOLL**\n `↳` **[jogador]** *fez uma embaixadinha, jogou a bola para o alto, e... FEZ UM GOLAÇO DE BICICLETA! Gol do* **[time]**\n ",
          "﹒₊˚𓂃꒰･:soccer:･꒱ -   **GOOOOOOOOLL**\n `↳` **[jogador]** *pegou e dominou a bola depois de um grande lançamento. Ele é audacioso e dá um chapéu, deixando o goleiro no chão para fazer um golaço! Gol do* **[time]**\n ",
        ];
    
        const falhas_events = [
          "﹒₊˚𓂃꒰･🧤･꒱ -   **DEFESAÇA!**\n `↳` *Jogada do* **[time]** \n  \n  `↳` [jogador] chuta para o gol, mas o goleiro vai buscar!\n ",
          "﹒₊˚𓂃꒰･💥･꒱ -   **QUASE!** \n `↳` *Jogada do* **[time]** \n  \n  `↳` [jogador] dispara no ataque, faz o cruzamento para a área, mas não acha ninguém para completar a jogada\n ",
          "﹒₊˚𓂃꒰･💥･꒱ -   **QUASE!** \n `↳` *Jogada do* **[time]** \n  \n  `↳` [jogador] consegue arrancar na ponta, tenta cruzar para a área, mas é bloqueado e perde a bola.\n ",
          "﹒₊˚𓂃꒰･🧤･꒱ -   **DEFESAÇA!** \n `↳` *Jogada do* **[time]** \n  \n  `↳` [jogador] dribla o zagueiro e chuta no canto do gol, mas o lance é defendido.\n ",
          "﹒₊˚𓂃꒰･🥅･꒱ -   **NA TRAVE!** \n `↳` *Jogada do* **[time]** \n  \n  `↳` [jogador] chuta com efeito para o gol, mas carimba a trave!\n ",
        ];    

        const fault_events = [
          "🟨 | **MAS QUE FALTA!**\n `↳` *O Jogador [jogador] foi atingido em cheio por [jogador]! O juiz economizou, poderia ter dado expulsão.*",
          "🟨 | **FALTA**\n `↳` *O jogador [jogador] atingiu o [jogador], jogador está ferido."
        ];

        const awaitingResponseForMatchEmbed = new EmbedBuilder()
        .setTitle("DreemyCards | Partida (Sem classificação)")
        .setDescription(`<:seta_roxa:996883080264552549> Uma partida está prestes a começar!\n**${find_duelist1.timeName}** x **${find_duelist2.timeName}**\n\nPara a partida começar <@${find_duelist2.id}> deve interagir com o botão abaixo.`)
        .setColor("DarkPurple")
        .setFooter({ text: `Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)` })
        .setThumbnail(`https://images-ext-2.discordapp.net/external/W3ZbsYZhp92sOZ1ctksQjLeOZu0zGZOXubRtFsLW-5A/%3Fsize%3D2048/https/cdn.discordapp.com/avatars/1130550766864715786/e0358aa5b1c64ef50bceb65230d4e0cd.png?width=479&height=479`);
    
        const generateButtonID_1 = uuid();
        const generateButtonID_1Button = new ButtonBuilder().setCustomId(generateButtonID_1).setLabel("Aceitar Duelo").setStyle(ButtonStyle.Secondary)
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(generateButtonID_1Button);
        try {
          await interaction.editReply({ content: `<@${interaction.user.id}> <@${find_duelist2.id}>`, embeds: [awaitingResponseForMatchEmbed], components: [row]});
        } catch (error) {
          releaseMatch();
          throw error;
        }
        const buttonFilter = (buttonInteraction: ButtonInteraction) => buttonInteraction.customId === generateButtonID_1;
        const buttonCollector = new ButtonCollector(interaction as unknown as ButtonInteraction, buttonFilter, client);

        const embed = new EmbedBuilder()
        .setTitle(`DreemyCards | Partida (0")`)
        .setDescription(`*${find_duelist1.timeName} x ${find_duelist2.timeName}* (0 - 0)\n\n**0"** ${normal_events[0]}`)
        .setColor("DarkPurple")
        .setFooter({ text: `Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)` })
        .setThumbnail(`https://images-ext-2.discordapp.net/external/W3ZbsYZhp92sOZ1ctksQjLeOZu0zGZOXubRtFsLW-5A/%3Fsize%3D2048/https/cdn.discordapp.com/avatars/1130550766864715786/e0358aa5b1c64ef50bceb65230d4e0cd.png?width=479&height=479`);

        buttonCollector.createCollector(find_duelist2.id, async(user: User, buttonInteraction: ButtonInteraction) => { 
          const eventsLog: string[] = [normal_events[0]];
          // Estado desta partida. Fica no callback e nao na classe, senao duas
          // partidas simultaneas partilhariam o placar e o relogio.
          let goalsDuelist1 = 0;
          let goalsDuelist2 = 0;
          let timeElapsed = 0;
          let intervaloAnunciado = false;
          let eventosGerados = 0;

          const updateEmbed = async (timeElapsed: number, golsTime1: number, golsTime2: number) => {
            const embed = new EmbedBuilder()
              .setTitle(`DreemyCards | Partida (${timeElapsed}")`)
              .setColor("DarkPurple")
              .setFooter({ text: `Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)` })
              .setThumbnail(`https://images-ext-2.discordapp.net/external/W3ZbsYZhp92sOZ1ctksQjLeOZu0zGZOXubRtFsLW-5A/%3Fsize%3D2048/https/cdn.discordapp.com/avatars/1130550766864715786/e0358aa5b1c64ef50bceb65230d4e0cd.png?width=479&height=479`)
              .setDescription(`**${find_duelist1.timeName}** x **${find_duelist2.timeName}** (${golsTime1} - ${golsTime2})\n\n**0"** ${
                eventsLog.join("\n")
              }`)
              .setFooter({ text: "Esta é uma partida oficial de DreemyCards (PARTIDA BETA)" });
      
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
              eventsLog.push(`**${MINUTO_INTERVALO}"** ${normal_events[2]}`);
              eventsLog.push(`**${MINUTO_INTERVALO}"** ${normal_events[1]}`);
              await updateEmbed(timeElapsed, goalsDuelist1, goalsDuelist2);
              scheduleMatchStep(TICK_MS, () => updateMatch());
              return;
            }

            timeElapsed = Math.min(proximoMinuto, MINUTO_FINAL);

            if (timeElapsed >= MINUTO_FINAL) {
              let victoryAnnouncement = "";
              if (goalsDuelist1 > goalsDuelist2) {
                victoryAnnouncement = `**${MINUTO_FINAL}"** 🏆 Fim de jogo! Vitória para o time: ${find_duelist1.timeName}`;
              } else if (goalsDuelist2 > goalsDuelist1) {
                victoryAnnouncement = `**${MINUTO_FINAL}"** 🏆 Fim de jogo! Vitória para o time: ${find_duelist2.timeName}`;
              } else {
                victoryAnnouncement = `**${MINUTO_FINAL}"** 🎲 Fim de jogo! Empate entre ${find_duelist1.timeName} e ${find_duelist2.timeName}`;
              }

              eventsLog.push(victoryAnnouncement);
              await updateEmbed(timeElapsed, goalsDuelist1, goalsDuelist2);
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

          const matchStartedEmbed = new EmbedBuilder()
          .setTitle("DreemyCards | Partida (Sem classificação)")
          .setDescription(`<:seta_roxa:996883080264552549> O pedido de partida foi aceito! A partida irá se iniciar em alguns instantes.\n**${find_duelist1.timeName}** x **${find_duelist2.timeName}**`)
          .setColor("DarkPurple")
          .setFooter({ text: `Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)` })
          .setThumbnail(`https://images-ext-2.discordapp.net/external/W3ZbsYZhp92sOZ1ctksQjLeOZu0zGZOXubRtFsLW-5A/%3Fsize%3D2048/https/cdn.discordapp.com/avatars/1130550766864715786/e0358aa5b1c64ef50bceb65230d4e0cd.png?width=479&height=479`);
          try {
            await interaction.editReply({ content: "", components: [], embeds: [matchStartedEmbed]})
          } catch (error) {
            console.error("[match] nao foi possivel anunciar o inicio da partida:", error);
            releaseMatch();
            return;
          }

          scheduleMatchStep(TICK_MS, async() => {
            const startedIn0Time = new EmbedBuilder()
            .setTitle(`${find_duelist1.timeName} x ${find_duelist2.timeName} (0")`)
            .setDescription(`<:seta_roxa:996883080264552549> O pedido de partida foi aceito! A partida irá se iniciar em alguns instantes.\n**${find_duelist1.timeName}** x **${find_duelist2.timeName}**`)
            .setColor("DarkPurple")
            .setFooter({ text: `Made with ❤ by flaxeeydeveloper (Insp.: Dream Team/Soccer Guru.)` })
            .setThumbnail(`https://images-ext-2.discordapp.net/external/W3ZbsYZhp92sOZ1ctksQjLeOZu0zGZOXubRtFsLW-5A/%3Fsize%3D2048/https/cdn.discordapp.com/avatars/1130550766864715786/e0358aa5b1c64ef50bceb65230d4e0cd.png?width=479&height=479`);
            await interaction.editReply({ content: "", components: [], embeds: [startedIn0Time]});
          });

          scheduleMatchStep(TICK_MS, async() => {
            await interaction.editReply({ content: "", components: [], embeds: [embed]});
            await updateMatch();
          });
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