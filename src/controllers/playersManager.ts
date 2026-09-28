import type DreemyClient from "../client";
import { time, warning } from "../functions/logger";
import { EmbedBuilder } from "discord.js";
import { error } from "../functions/logger";



export async function cards2client(client: DreemyClient) {
  /* Botar os jogadores em suas devidas categorias. */
  const players = await client.prisma.dreemycards_players.findUnique({
    where: { fdc: "1" },
  }); // FDC = 1; (Jogadores [PRODUÇÃO]).
  if (!players) {
    client.jogadores = {
      jogadores_bronze: [],
      jogadores_prata: [],
      jogadores_ouro: [],
      jogadores_especial: [],
      jogadores_secreto: [],
      jogadores_all: [],
    };
    console.warn("[Players Controller] Nenhum catálogo de jogadores foi encontrado (fdc=1).");
    return;
  }
  client.jogadores = {
    jogadores_bronze: players.bronze_players,
    jogadores_prata: players.prata_players,
    jogadores_ouro: players.ouro_players,
    jogadores_especial: players.especial_players,
    jogadores_secreto: players.secreto_players,
    jogadores_all: players.all_players,
  };
  console.log(
    `[ ${warning(
      `Players Controller`
    )} ] ${time()} Reloaded all players (FROM DATABASE.)`
  );
}
export function randomizeCards(
  raridades: Array<string>,
  chances: Array<number>
) {
  var arrayShuffle = function (array) {
    for (
      var i = 0, length = array.length, swap = 0, temp = "";
      i < length;
      i++
    ) {
      swap = Math.floor(Math.random() * (i + 1));
      temp = array[swap];
      array[swap] = array[i];
      array[i] = temp;
    }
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
  const randomize = percentageChance(raridades, chances);
  return randomize;
}

export function generatePlayer(
  client: DreemyClient,
  percentageChanceResult: string
) {
  if (percentageChanceResult === "bronze") {
    const result2resolve = Math.floor(
      Math.random() * client.jogadores.jogadores_bronze.length
    );
    const resolve = client.jogadores.jogadores_bronze[result2resolve];
    return resolve;
  }
  if (percentageChanceResult === "prata") {
    const result2resolve = Math.floor(
      Math.random() * client.jogadores.jogadores_prata.length
    );
    const resolve = client.jogadores.jogadores_prata[result2resolve];
    return resolve;
  }
  if (percentageChanceResult === "ouro") {
    const result2resolve = Math.floor(
      Math.random() * client.jogadores.jogadores_ouro.length
    );
    const resolve = client.jogadores.jogadores_ouro[result2resolve];
    return resolve;
  }
  if (percentageChanceResult === "especial") {
    const result2resolve = Math.floor(
      Math.random() * client.jogadores.jogadores_especial.length
    );
    const resolve = client.jogadores.jogadores_especial[result2resolve];
    return resolve;
  }
  if (percentageChanceResult === "secreto") {
    const result2resolve = Math.floor(
      Math.random() * client.jogadores.jogadores_secreto.length
    );
    const resolve = client.jogadores.jogadores_secreto[result2resolve];
    return resolve;
  }
  return null; // Invalid player.
}

export function resolvePlayerPosition(player) {
  let posicaoCompleta;
  switch (player.pos) {
    case "gk":
      posicaoCompleta = "Goleiro";
      break;
    case "zag":
      posicaoCompleta = "Zagueiro";
      break;
    case "mc":
      posicaoCompleta = "Meio Campo";
      break;
    case "ca":
      posicaoCompleta = "Centro Avante";
      break;
    case "p":
      posicaoCompleta = "Ponta";
      break;
    default:
      posicaoCompleta = player.pos;
      break;
  }

  return posicaoCompleta;
}

export async function calculateTeamPlayers(jogadores) {
  let valor = 0;
  if (jogadores.gol !== "000000") {
    const goleiroValue = await calculatePlayer(jogadores.gol, "compra");
    valor += Number(goleiroValue.value);
  }

  if (jogadores.ca !== "000000") {
    const caValue = await calculatePlayer(jogadores.ca, "compra");
    valor += Number(caValue.value);
  }

  if (jogadores.zag[0] !== "000000") {
    const zagueiroValue = await calculatePlayer(jogadores.zag[0], "compra");
    valor += Number(zagueiroValue.value);
  }

  if (jogadores.zag[1] !== "000000") {
    const zagueiroValue = await calculatePlayer(jogadores.zag[1], "compra");
    valor += Number(zagueiroValue.value);
  }

  if (jogadores.zag[2] !== "000000") {
    const zagueiroValue = await calculatePlayer(jogadores.zag[2], "compra");
    valor += Number(zagueiroValue.value);
  }

  if (jogadores.zag[3] !== "000000") {
    const zagueiroValue = await calculatePlayer(jogadores.zag[3], "compra");
    valor += Number(zagueiroValue.value);
  }

  if (jogadores.mc[0] !== "000000") {
    const meiocampoValue = await calculatePlayer(jogadores.mc[0], "compra");
    valor += Number(meiocampoValue.value);
  }

  if (jogadores.mc[1] !== "000000") {
    const meiocampoValue = await calculatePlayer(jogadores.mc[1], "compra");
    valor += Number(meiocampoValue.value);
  }

  if (jogadores.mc[2] !== "000000") {
    const meiocampoValue = await calculatePlayer(jogadores.mc[2], "compra");
    valor += Number(meiocampoValue.value);
  }

  if (jogadores.p[0] !== "000000") {
    const pontaValue = await calculatePlayer(jogadores.p[0], "compra");
    valor += Number(pontaValue.value);
  }

  if (jogadores.p[1] !== "000000") {
    const pontaValue = await calculatePlayer(jogadores.p[1], "compra");
    valor += Number(pontaValue.value);
  }

  const formatted = valor.toLocaleString("pt-BR", {
    style: "currency",
    currency: "EUR",
  });
  return formatted;
}

export function calculatePlayer(player, type) {
  if (type === "compra") {
    let vendaValor = 0;
    const overall = parseInt(player.overall);

    if (overall === 60) {
      vendaValor = 2000000;
    } else if (overall === 61) {
      vendaValor = 2500000;
    } else if (overall === 62) {
      vendaValor = 3000000;
    } else if (overall >= 63 && overall <= 67) {
      vendaValor = 3500000;
    } else if (overall >= 68 && overall <= 69) {
      vendaValor = 4000000;
    } else if (overall === 70) {
      vendaValor = 5000000;
    } else if (overall === 71) {
      vendaValor = 5500000;
    } else if (overall === 72) {
      vendaValor = 6750000;
    } else if (overall === 73) {
      vendaValor = 7500000;
    } else if (overall === 74) {
      vendaValor = 9000000;
    } else if (overall === 75) {
      vendaValor = 12500000;
    } else if (overall === 76) {
      vendaValor = 15000000;
    } else if (overall === 77) {
      vendaValor = 17500000;
    } else if (overall === 78) {
      vendaValor = 20000000;
    } else if (overall === 79) {
      vendaValor = 22500000;
    } else if (overall === 80) {
      vendaValor = 27500000;
    } else if (overall === 81) {
      vendaValor = 30000000;
    } else if (overall === 82) {
      vendaValor = 35000000;
    } else if (overall === 83) {
      vendaValor = 45500000;
    } else if (overall === 84) {
      vendaValor = 55000000;
    } else if (overall === 85) {
      vendaValor = 70000000;
    } else if (overall === 86) {
      vendaValor = 80000000;
    } else if (overall === 87) {
      vendaValor = 90000000;
    } else if (overall === 88) {
      vendaValor = 100000000;
    } else if (overall === 89) {
      vendaValor = 125000000;
    } else if (overall === 90) {
      vendaValor = 150000000;
    } else if (overall === 91) {
      vendaValor = 175000000;
    } else if (overall === 92) {
      vendaValor = 200000000;
    } else if (overall === 93) {
      vendaValor = 250000000;
    } else if (overall === 94) {
      vendaValor = 300000000;
    } else if (overall === 95) {
      vendaValor = 350000000;
    } else if (overall === 96) {
      vendaValor = 400000000;
    } else if (overall === 97) {
      vendaValor = 550000000;
    } else if (overall === 98) {
      vendaValor = 650000000;
    } else if (overall >= 99) {
      vendaValor = 1000000000;
    }

    const formatted = vendaValor.toLocaleString("pt-BR", {
      style: "currency",
      currency: "EUR",
    });
    return { value: vendaValor, format: formatted };
  }
  if (type === "venda") {
    let vendaValor = 0;
    const overall = parseInt(player.overall);

    if (overall === 60) {
      vendaValor = 500000;
    } else if (overall === 61) {
      vendaValor = 600000;
    } else if (overall === 62) {
      vendaValor = 700000;
    } else if (overall >= 63 && overall <= 67) {
      vendaValor = 750000;
    } else if (overall >= 68 && overall <= 69) {
      vendaValor = 850000;
    } else if (overall === 70) {
      vendaValor = 1000000;
    } else if (overall === 71) {
      vendaValor = 1100000;
    } else if (overall === 72) {
      vendaValor = 1200000;
    } else if (overall === 73) {
      vendaValor = 1400000;
    } else if (overall === 74) {
      vendaValor = 1500000;
    } else if (overall === 75) {
      vendaValor = 1800000;
    } else if (overall === 76) {
      vendaValor = 2300000;
    } else if (overall === 77) {
      vendaValor = 2400000;
    } else if (overall === 78) {
      vendaValor = 2500000;
    } else if (overall === 79) {
      vendaValor = 2750000;
    } else if (overall === 80) {
      vendaValor = 3000000;
    } else if (overall === 81) {
      vendaValor = 3500000;
    } else if (overall === 82) {
      vendaValor = 4000000;
    } else if (overall === 83) {
      vendaValor = 5500000;
    } else if (overall === 84) {
      vendaValor = 7000000;
    } else if (overall === 85) {
      vendaValor = 8500000;
    } else if (overall === 86) {
      vendaValor = 9500000;
    } else if (overall === 87) {
      vendaValor = 12500000;
    } else if (overall === 88) {
      vendaValor = 15000000;
    } else if (overall === 89) {
      vendaValor = 20000000;
    } else if (overall === 90) {
      vendaValor = 27500000;
    } else if (overall === 91) {
      vendaValor = 32000000;
    } else if (overall === 92) {
      vendaValor = 35500000;
    } else if (overall === 93) {
      vendaValor = 38000000;
    } else if (overall === 94) {
      vendaValor = 43000000;
    } else if (overall === 95) {
      vendaValor = 47000000;
    } else if (overall === 96) {
      vendaValor = 55000000;
    } else if (overall === 97) {
      vendaValor = 60000000;
    } else if (overall === 98) {
      vendaValor = 90000000;
    } else if (overall >= 99) {
      vendaValor = 150000000;
    }

    const formatted = vendaValor.toLocaleString("pt-BR", {
      style: "currency",
      currency: "EUR",
    });
    return { value: vendaValor, format: formatted };
  }
}

export async function generatePlayers(
  raridades_chances: any,
  client: DreemyClient,
  cards: number
) {
  const players: any[] = [];
  const generatedPlayersMap = new Map();
  const maxAttempts = Math.max(cards * 100, 100);
  let attempts = 0;
  const card_raridades: Array<string> = [
    "bronze",
    "prata",
    "ouro",
    "especial",
    "secreto",
  ];
  while (generatedPlayersMap.size < cards && attempts < maxAttempts) {
    attempts++;
    const randomizeResult = randomizeCards(card_raridades, raridades_chances);
    const generatedPlayer: any = generatePlayer(client, randomizeResult);
    if (
      generatedPlayer &&
      generatedPlayer.pos &&
      !generatedPlayersMap.has(generatedPlayer.nome)
    ) {
      generatedPlayersMap.set(generatedPlayer.nome, generatedPlayer);
      players.push(generatedPlayer);
    }
  }

  if (generatedPlayersMap.size < cards) {
    throw new Error(`Não foi possível sortear ${cards} jogadores únicos após ${maxAttempts} tentativas.`);
  }

  players.sort((a, b) => a.overall - b.overall);
  return players;
}

export async function calculateRaridades(type: string) {
  if (!["bronze", "raro", "épico", "lendário"].includes(type.toLowerCase())) return console.error(`[ Unexpected Error ] : calculateRaridades<type>: type is indifferent`);
  if(type.toLowerCase() === "bronze") return [134, 40, 22, 3, 1];
  if(type.toLowerCase() === "raro") return [25, 37, 24, 2, 1];
  if(type.toLowerCase() === "épico") return [15, 34, 34, 4, 2];
  if(type.toLowerCase() === "lendário") return [0, 37, 50, 10, 3];
};

export async function definePrice(type: string) {
  if(type.toLowerCase() === "bronze") return 15000000;
  if(type.toLowerCase() === "raro") return 30000000;
  if(type.toLowerCase() === "épico") return 50000000;
  if(type.toLowerCase() === "lendário") return 75000000;
};

export async function shop_findByNameInClient(name: string, client: DreemyClient) {
  const all_players = client.jogadores.jogadores_all;
  let requestedPlayer;
    for(const player of all_players) {
      if(player.nome.toLowerCase() === name) {
        requestedPlayer = player;
      };
    };
    return requestedPlayer;
};

export function x() {}definePrice;

export function resolvePlayers(client: DreemyClient, player: any) {
  const pos_goleiro = player.jogadores.gol;
  const pos_zagueiro1 = player.jogadores.zag[0];
  const pos_zagueiro2 = player.jogadores.zag[1];
  const pos_zagueiro3 = player.jogadores.zag[2];
  const pos_zagueiro4 = player.jogadores.zag[3];
  const pos_meiocampo1 = player.jogadores.mc[0];
  const pos_meiocampo2 = player.jogadores.mc[1];
  const pos_meiocampo3 = player.jogadores.mc[2];
  const pos_ponta1 = player.jogadores.p[0];
  const pos_ponta2 = player.jogadores.p[1];
  const pos_centroavante = player.jogadores.ca;

  function formatarNomeJogador(nome: string): string {
    const regex = /\([^)]+\)/g; // Expressão regular para encontrar texto entre parênteses
  
    if (nome.includes('(')) {
      return nome.replace(regex, "").trim(); // Remover texto entre parênteses e espaços extras
    } else {
      return nome.trim();
    }
  }

  const text_goleiro = pos_goleiro === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_goleiro.nome);
  const text_zagueiro1 = pos_zagueiro1 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_zagueiro1.nome);
  const text_zagueiro2 = pos_zagueiro2 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_zagueiro2.nome);
  const text_zagueiro3 = pos_zagueiro3 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_zagueiro3.nome);
  const text_zagueiro4 = pos_zagueiro4 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_zagueiro4.nome);
  const text_meiocampo1 = pos_meiocampo1 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_meiocampo1.nome);
  const text_meiocampo2 = pos_meiocampo2 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_meiocampo2.nome);
  const text_meiocampo3 = pos_meiocampo3 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_meiocampo3.nome);
  const text_ponta1 = pos_ponta1 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_ponta1.nome);
  const text_ponta2 = pos_ponta2 === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_ponta2.nome);
  const text_centroavante = pos_centroavante === "000000" ? "`Indefinido`" : formatarNomeJogador(pos_centroavante.nome);

  const noArgumentEmbed = new EmbedBuilder()
  .setTitle(`[${player.timeSigla}] ${player.timeName}`)
  .setDescription(`Aqui está as posições do time **${player.timeName}**: \n\n<:seta_roxa:996883080264552549> Goleiro(**1**): **${text_goleiro}**\n<:seta_roxa:996883080264552549> Zagueiro 1(**2**): **${text_zagueiro1}**\n<:seta_roxa:996883080264552549> Zagueiro 2(**3**): **${text_zagueiro2}**\n<:seta_roxa:996883080264552549> Zagueiro 3(**4**): **${text_zagueiro3}**\n<:seta_roxa:996883080264552549> Zagueiro 4(**5**): **${text_zagueiro4}**\n<:seta_roxa:996883080264552549> Meio Campo 1(**6**): **${text_meiocampo1}**\n<:seta_roxa:996883080264552549> Meio Campo 2(**7**): **${text_meiocampo2}**\n<:seta_roxa:996883080264552549> Meio Campo 3(**8**): **${text_meiocampo3}**\n<:seta_roxa:996883080264552549> Ponta 1(**9**): **${text_ponta1}**\n<:seta_roxa:996883080264552549> Ponta 2(**10**): **${text_ponta2}**\n<:seta_roxa:996883080264552549> Centro Avante(**11**): **${text_centroavante}**`)
  .setColor("DarkPurple")
  .setFooter({ text: `⚠ | Para definir os jogadores de cada posição use o comando '/position'.`})
  .setThumbnail(`https://images-ext-1.discordapp.net/external/DpQ5QGKD4oBCKOTT4FVwVDbJs41rdu5VTTWiIPlk-Mc/%3Fsize%3D4096/https/cdn.discordapp.com/icons/981273594963300382/6b4e86edcf8345d1fedb7af4fa7846dd.png?width=480&height=480`);

  const obj = {
      pos_goleiro: text_goleiro,
      pos_zagueiro1: text_zagueiro1,
      pos_zagueiro2: text_zagueiro2,
      pos_zagueiro3: text_zagueiro3,
      pos_zagueiro4: text_zagueiro4,
      pos_meiocampo1: text_meiocampo1,
      pos_meiocampo2: text_meiocampo2,
      pos_meiocampo3: text_meiocampo3,
      pos_ponta1: text_ponta1,
      pos_ponta2: text_ponta2,
      pos_centroavante: text_centroavante,
      noArgumentEmbed: noArgumentEmbed
  };

  return obj;
};


export function resolvePlayer(client: DreemyClient, elenco: string[], player: string) {

  return new Promise((resolve, reject) => {
      const players = client.jogadores.jogadores_all;
      const userElenco = elenco;
      let objectPlayers = {};

      userElenco.forEach((jogadorID: string) => {
          for (const jogador of players) {
              if (jogador.id === jogadorID) {
                  objectPlayers[jogadorID] = jogador;
              }
          }
      });

      const playerArray = Object.keys(objectPlayers).map((key) => objectPlayers[key]);
      resolve(playerArray);
  });
};



export function resolvePlayer_1(client: DreemyClient, elenco: string[], player_requested: string) {
  return new Promise((resolve, reject) => {
    const all_players = client.jogadores.jogadores_all;

    for (const player of all_players) {
      if (player.nome.toLowerCase() === player_requested.toLowerCase()) {
        if (!elenco.includes(player.id)) {
          reject("not_in_elenco");
        } else {
          resolve(player);
        }
        return; // Importante sair do loop após encontrar o jogador
      }
    }

    reject("player_not_exists"); // Se nenhum jogador for encontrado
  });
}
