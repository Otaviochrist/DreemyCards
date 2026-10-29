import { characterLabel } from "./narration";
import { EmbedBuilder } from "discord.js";
import { COLORS } from "../ui/theme";
import type { ChatInputCommandInteraction } from "discord.js";
import { DIE_MAX_PLACED_SHOT, DRIBBLE_STARS, MINIMA, RP_ATTR_LABEL, type RpAttr } from "../config/rp";
import { effectiveDie, totalRoll, dieFor, onNaturalPosition, shotMin, skillBonus } from "./dice";
import { narrate } from "./templates";
import type { MatchState, SheetView, StreetAction } from "./types";

export type DisplayAction =
    | StreetAction
    | { kind: "defense"; defense: "desarme" | "carrinho" | "ignorar"; attr?: RpAttr }
    | { kind: "gkOut" }
    | { kind: "shootout"; defend: boolean };
export function actionFromInteraction(i: ChatInputCommandInteraction): DisplayAction | null {
    if (i.commandName === "campeonato" && i.options.getSubcommand() === "penalti")
        return { kind: "shootout", defend: i.options.getString("acao", true) === "save" };
    const type = i.options.getString("tipo");
    switch (i.commandName) {
        case "passe":
            return { kind: "pass", pass: type as "short" | "long" };
        case "correr":
            return { kind: "run" };
        case "dominar":
            return { kind: "control" };
        case "drible":
            return { kind: "dribble", dribble: type as keyof typeof DRIBBLE_STARS };
        case "chute":
            return { kind: "shot", placed: type === "placed" };
        case "cabeceio":
            return { kind: "header", header: type as "chute" | "dominio" | "passe" };
        case "bola-parada":
            return { kind: "setPiece", piece: type as "fk" | "pen" | "throwin" | "corner" };
        case "goleiro":
            return type === "defesa"
                ? { kind: "defense", defense: "desarme" }
                : type === "sair"
                  ? { kind: "gkOut" }
                  : { kind: "setPiece", piece: "gkLaunch" };
        case "defender":
            return { kind: "defense", defense: type === "ignorar" ? "ignorar" : type === "carrinho" ? "carrinho" : "desarme" };
        default:
            return null;
    }
}
export function actionInfo(
    action: DisplayAction,
    state: MatchState,
): { title: string; emoji: string; attr: RpAttr | null; minimum: string; description: string } {
    const zone =
        state.sector === 5
            ? "na entrada da área"
            : state.sector >= 6
              ? "dentro da área"
              : state.sector === 4
                ? "no meio-campo"
                : "no campo de defesa";
    const place = `${zone}, no setor ${state.sector}/7`;
    switch (action.kind) {
        case "shot":
            return {
                title: action.placed ? "Chute colocado" : "Chute",
                emoji: "💥",
                attr: "chute",
                minimum: String(shotMin(state.sector, action.placed) ?? "setor inválido"),
                description: `estava ${place} e encontrou espaço para preparar a finalização. ${action.placed ? "Ajustou o corpo e buscou colocar a bola longe do alcance do goleiro, priorizando a precisão na direção do gol." : "Firmou o pé de apoio e bateu com força, tentando aproveitar a brecha antes que a marcação fechasse o caminho até o gol."} O marcador pode tentar travar o chute; se passar, o goleiro ainda precisa defender.`,
            };
        case "pass":
            return {
                title: action.pass === "long" ? "Passe longo" : "Passe curto",
                emoji: "🎯",
                attr: "passe",
                minimum: String(action.pass === "long" ? MINIMA.passeLongo : MINIMA.passeCurto),
                description: `observou a movimentação dos companheiros ${place} e procurou uma linha de passe. ${action.pass === "long" ? "Preparou uma bola mais longa para ganhar terreno e alcançar um companheiro à frente da marcação." : "Optou por uma troca curta para manter a construção da jogada e oferecer uma opção segura ao time."} O adversário acompanha o lance e pode tentar cortar a trajetória antes da recepção.`,
            };
        case "run":
            return {
                title: "Condução",
                emoji: "🏃",
                attr: "correr",
                minimum: String(MINIMA.correr),
                description: `partiu com a bola ${place}, procurando espaço para avançar sem perder o controle. Acelerou com toques próximos aos pés e tentou ganhar terreno antes da aproximação do marcador. A condução exige controle do ritmo e pode terminar em um duelo de drible para superar a marcação.`,
            };
        case "control":
            return {
                title: "Domínio",
                emoji: "⚽",
                attr: "dominio",
                minimum: String(MINIMA.dominio),
                description: `se posicionou ${place} para receber a bola e preparar a continuação da jogada. Ajustou o corpo à trajetória e tentou amortecer o contato, mantendo a bola perto dos pés. Um domínio seguro permite escolher a próxima ação; um toque mal executado pode entregar a posse ao adversário.`,
            };
        case "dribble":
            return {
                title: `Drible — ${action.dribble}`,
                emoji: "✨",
                attr: "drible",
                minimum: `${MINIMA[action.dribble]} · ${DRIBBLE_STARS[action.dribble]}★`,
                description: `encarou a marcação ${place} e escolheu a finta ${action.dribble} para criar uma passagem. Trabalhou o movimento do corpo e a mudança de direção, tentando induzir o adversário ao lado errado. A execução precisa abrir espaço sem deixar a bola exposta para o desarme.`,
            };
        case "headerSave":
            if (action.source === "shot")
                return {
                    title: "Chute",
                    emoji: "💥",
                    attr: "chute",
                    minimum: "Marcação superada; aguarda defesaGk",
                    description: `passou pela marcação e finalizou com chute ${action.shotTotal}. O goleiro deve responder para definir o resultado.`,
                };
            return {
                title: "Cabeceio",
                emoji: "🗣️",
                attr: "cabeceio",
                minimum: "Disputa aérea vencida; aguarda defesaGk",
                description: `venceu a disputa aérea e finalizou com cabeceio ${action.shotTotal}. O goleiro deve responder para definir o resultado.`,
            };
        case "header":
            return {
                title: "Cabeceio",
                emoji: "🗣️",
                attr: "cabeceio",
                minimum: String(
                    action.header === "chute"
                        ? MINIMA.cabeceioChute
                        : action.header === "passe"
                          ? MINIMA.cabeceioPasse
                          : MINIMA.cabeceioDominio,
                ),
                description: `acompanhou a bola pelo alto ${place} e ajustou o tempo de salto para disputar o contato. ${action.header === "chute" ? "Buscou direcionar a cabeçada ao gol, usando o posicionamento para surpreender o goleiro." : action.header === "passe" ? "Tentou desviar a bola para um companheiro, mantendo o ataque em movimento." : "Tentou amortecer a bola de cabeça para controlá-la e preparar a próxima ação."} A precisão do contato determina o rumo do lance.`,
            };
        case "setPiece": {
            const details = {
                fk: {
                    title: "Cobrança de falta",
                    emoji: "🥅",
                    attr: "cobrancaFalta" as const,
                    minimum: String(state.sector >= 6 ? MINIMA.falta67 : MINIMA.falta57),
                    text: "organizou a cobrança de falta, observou o posicionamento da defesa e escolheu a direção da batida. Preparou a aproximação para superar a marcação e enviar a bola ao gol, enquanto o goleiro acompanha cada movimento.",
                },
                pen: {
                    title: "Pênalti",
                    emoji: "🎯",
                    attr: "penalti" as const,
                    minimum: String(MINIMA.penalti),
                    text: "assumiu a cobrança de pênalti e se concentrou antes de partir para a bola. Escolheu o canto e preparou a batida, tentando evitar que o goleiro antecipasse a direção. A cobrança e a reação do goleiro decidem o desfecho.",
                },
                throwin: {
                    title: "Lateral",
                    emoji: "🙌",
                    attr: null,
                    minimum: "Sem rolagem mínima; cobrança de lateral",
                    text: "pegou a bola junto à linha lateral e procurou uma opção para recolocar o time em movimento. Observou os companheiros e preparou a reposição, buscando um receptor que pudesse continuar a jogada sem entregar a posse.",
                },
                corner: {
                    title: "Escanteio",
                    emoji: "🚩",
                    attr: null,
                    minimum: "Cobrança de escanteio",
                    text: "cobrou o escanteio para a área. A bola chega alta e pode ser dominada ou disputada de cabeça.",
                },
                gkLaunch: {
                    title: "Lançamento do goleiro",
                    emoji: "🧤",
                    attr: "defesaGk" as const,
                    minimum: String(MINIMA.gkLaunch),
                    text: "avaliou a movimentação à frente e preparou um lançamento para iniciar a construção do ataque. Buscou enviar a bola pelo alto, ganhando terreno e procurando um companheiro para receber. O receptor deverá controlar a bola antes de continuar a jogada.",
                },
            }[action.piece];
            return { ...details, description: details.text };
        }
        case "defense":
            if (action.defense === "ignorar")
                return {
                    title: "Ignorar o lance",
                    emoji: "👀",
                    attr: null,
                    minimum: "Sem rolagem",
                    description: "deixou o chute seguir. Se sair, será tiro de meta; se atingir o alvo, o goleiro ainda deve defender.",
                };
            if (action.attr === "cabeceio")
                return {
                    title: "Disputa de cabeceio",
                    emoji: "🗣️",
                    attr: "cabeceio",
                    minimum: "Disputa de cabeceio contra cabeceio",
                    description:
                        "subiu para disputar a bola. Sua rolagem de cabeceio decide quem vence o contato; uma finalização vencedora ainda exige a defesa do goleiro.",
                };
            if (action.attr === "defesaGk" || action.attr === "defesaPenalti" || action.attr === "defesaFalta")
                return {
                    title: "Defesa do goleiro",
                    emoji: "🧤",
                    attr: action.attr,
                    minimum: "Disputa contra a finalização do adversário",
                    description: `acompanhou a preparação da finalização ${place} e se posicionou para fechar o ângulo. Ajustou a base e procurou ler a direção da bola antes de reagir, tentando impedir que o chute encontrasse o gol. Sua rolagem será comparada à finalização já registrada do adversário para definir o resultado do duelo.`,
                };
            return {
                title: action.defense === "carrinho" ? "Carrinho" : "Desarme",
                emoji: "🛡️",
                attr: action.attr ?? "desarme",
                minimum:
                    action.defense === "carrinho"
                        ? `7 para evitar falta; consome 1 ação extra, sem bônus no duelo`
                        : "1–3: falta; 4+: disputa contra o ataque",
                description: `leu a movimentação do adversário ${place} e tentou interromper a jogada com ${action.defense}. Aproximou-se no momento do contato, buscando recuperar a bola ou fechar a trajetória antes que o ataque progredisse. Uma abordagem mal executada pode deixar espaço ou provocar uma falta.`,
            };
        case "shootout":
            return {
                title: action.defend ? "Defesa de pênalti" : "Cobrança de pênalti",
                emoji: action.defend ? "🧤" : "🎯",
                attr: action.defend ? "defesaPenalti" : "penalti",
                minimum: action.defend ? "Igualar ou superar a cobrança para defender" : `${MINIMA.penalti} e superar a defesa do goleiro`,
                description: action.defend
                    ? "acompanhou a aproximação do cobrador e ajustou sua posição entre as traves. Procurou ler o movimento de apoio e a direção da batida antes de reagir. A comparação das rolagens define se a cobrança termina em gol ou defesa."
                    : "se preparou para sua cobrança na disputa de pênaltis. Escolheu a direção, ajustou o passo de aproximação e buscou uma batida firme para superar o goleiro. O resultado fica pendente até a oposição completar sua defesa.",
            };
        case "gkOut":
            return {
                title: "Saída do goleiro",
                emoji: "🧤",
                attr: "defesaGk",
                minimum: "d12 fixo: 1–5 = −1; 6 = neutro; 7–12 = +1 face na próxima defesa",
                description:
                    "avançou para fechar o ângulo do chute em 6/7 ou 7/7. O resultado do d12 modifica apenas a próxima defesa; a ficha permanece igual.",
            };
    }
}
function nextStep(state: MatchState): string {
    if (state.phase === "ended")
        return "Este período/jogo terminou. Confira `/partida status` para acompanhar a continuação ou o resultado.";
    if (state.phase === "penalties")
        return "Os capitães devem definir `/competicao → Ordem dos pênaltis`; os cobradores e goleiros usam `/competicao → Disputa de pênaltis`.";
    if (state.deadBall)
        return {
            kickoff: "A bola volta ao meio. O time com a posse pode iniciar a construção com `/passe tipo:Curto`.",
            throwin: "O time com a posse deve cobrar o lateral com `/bola-parada tipo:Lateral`.",
            goalkick: "O goleiro do time com a posse pode repor com `/goleiro tipo:Lançamento`.",
            corner: "O time com a posse deve cobrar com `/bola-parada tipo:Escanteio`.",
            fk:
                state.sector >= 5
                    ? "O time com a posse cobra a falta com `/passe` ou chuta com `/bola-parada tipo:Falta` (setores 5-7)."
                    : "O time com a posse cobra a falta com `/passe`; chute de falta só nos setores 5-7.",
            pen: "O cobrador do time com a posse deve usar `/bola-parada tipo:Pênalti`.",
        }[state.deadBall];
    if (state.possession === "npc")
        return "A posse passou ao adversário. A defesa pode reagir com `/defender`; confira `/partida status` para acompanhar quem está apto.";
    if (state.needsControl)
        return `${state.ballHolder?.kind === "sheet" ? characterLabel(state.ballHolder.controllerId) : "Quem recebe"} deve usar ${state.aerial || state.hybridReception ? "`/dominar` ou `/cabeceio` (domínio, passe ou chute)" : "`/dominar` antes de continuar a jogada"}.`;
    if (state.phase === "await_dribble") return "O jogador com a bola deve concluir a disputa com `/drible`.";
    return `O time com a posse pode continuar com passe ou condução${state.sector >= 5 ? ", ou finalizar com o tipo de chute permitido neste setor" : ""}. Respeite o rodízio; consulte \`/partida status\` para ver quem está apto.`;
}
export function formatRpAction(
    action: DisplayAction,
    sheet: SheetView,
    before: MatchState,
    after: MatchState,
    outcome: string,
    options: { pendingId?: string; scoreboard?: string; test?: boolean; awaitingRoll?: boolean; rolled?: number; next?: string } = {},
): string {
    const info = actionInfo(action, before),
        user = characterLabel(sheet.discordId);
    let die = info.attr ? dieFor(sheet.dice, info.attr, onNaturalPosition(sheet.position, info.attr)) : null;
    if (action.kind === "gkOut") die = 12;
    if (action.kind === "shot" && action.placed && die !== null) die = Math.min(die, DIE_MAX_PLACED_SHOT);
    const angle =
        action.kind === "defense" && (action.attr === "defesaGk" || action.attr === "defesaFalta") && before.keeperAngle?.side === "human"
            ? before.keeperAngle.modifier
            : 0;
    const bonus =
        action.kind === "gkOut"
            ? 0
            : (info.attr ? skillBonus(sheet.skillId, info.attr, before.sector, action.kind === "shot" && action.placed) : 0) + angle;
    const line = outcome.includes("\n") ? outcome.slice(outcome.indexOf("\n") + 1) : outcome;
    const next =
        options.next ??
        (options.awaitingRoll
            ? `${user} deve clicar em **Rolar**. Nenhum dado foi rolado e nenhum resultado foi definido ainda.`
            : options.pendingId
              ? options.pendingId.startsWith("npc:")
                  ? `${characterLabel(options.pendingId)} aguarda narrador. O capitão ou administrador deve atribuir alguém pelos botões de /partida status. A rolagem do ataque permanece registrada.`
                  : `${characterLabel(options.pendingId)} deve reagir com \`/defender\` ou pelos botões abaixo com a ficha indicada. Para NPCs, somente o narrador atribuído pode agir; se estiver ausente, o capitão deve substituí-lo. Para fichas humanas, um companheiro pode assumir após 3 minutos. A rolagem do ataque já foi registrada; o resultado aguarda a rolagem da oposição.`
              : nextStep(after));
    const rows = [
        `**ˋ﹒ ${info.emoji} ੭ . ${info.title} — ${user} ര ㆍ◜**`,
        "",
        `໒ ${user} ${info.description}`,
        "",
        `ㅤㅤㅤıll ．𝐈nformações ㆍ${user}．`,
        "",
        `⊹₊﹒›﹐ **Atributo usado** ﹕ ${info.attr ? RP_ATTR_LABEL[info.attr] : "Não se aplica"}`,
        `⊹₊﹒›﹐ **Roll do usuário** ﹕ ${die === null ? "Sem rolagem" : `d${effectiveDie(die, bonus)}${bonus ? ` (${bonus > 0 ? "+" : ""}${bonus} faces)` : ""} (atributo da ficha: d${sheet.dice[info.attr!]})`}`,
        `⊹₊﹒›﹐ **Requisito mínimo** ﹕ ${info.minimum}`,
        ...(options.rolled !== undefined
            ? [`⊹₊﹒›﹐ **Rolagem ${line.includes("Empate em ") ? "inicial" : "obtida"}** ﹕ ${options.rolled}`]
            : []),
        ...((!options.pendingId || action.kind === "defense") && !options.awaitingRoll && line.trim()
            ? ["", `凌﹒›﹐ **Resultado** ﹕ ${line}`]
            : []),
        ...(before.half !== after.half
            ? ["", `**Fim do ${before.half === 1 ? "primeiro tempo" : "período"}. Saída do próximo período em 4/7, com passe curto.**`]
            : []),
        ...(after.lastAttack
            ? [
                  "",
                  "**ÚLTIMO LANCE: o ataque continua até gol, defesa com posse ou recuperação adversária. Cobranças de escanteio, falta e pênalti continuam.**",
              ]
            : after.offensiveThisHalf === (after.actionsPerHalf ?? 21) - 1
              ? ["", "**Atenção: o próximo lance é o último do período.**"]
              : []),
        "",
        `໒ ${next}`,
        "",
        options.scoreboard ?? narrate(after, "").trim(),
        ...(options.test
            ? [
                  "",
                  "**Partida de teste** · sem XP ou lesões. Use `/partida testar` para reposicionar ou `/partida encerrar-teste` para sair.",
              ]
            : []),
    ];
    return rows.map((row) => (row ? `> *${row}*` : "> ㅤ")).join("\n");
}

export function rpActionEmbed(text: string): EmbedBuilder {
    return new EmbedBuilder()
        .setColor(COLORS.brand)
        .setDescription(text)
        .setFooter({ text: "Dreemy Champions · próxima ação indicada no lance" });
}
export function sampledActionTotal(action: DisplayAction, sheet: SheetView, state: MatchState, sample: number): number | null {
    if (action.kind === "gkOut") return Math.floor(sample * 12) + 1;
    if (action.kind === "headerSave") return action.shotTotal;
    const { attr } = actionInfo(action, state);
    if (!attr) return null;
    let faces = dieFor(sheet.dice, attr, onNaturalPosition(sheet.position, attr));
    if (action.kind === "shot" && action.placed) faces = Math.min(faces, DIE_MAX_PLACED_SHOT);
    const angle =
        action.kind === "defense" && (action.attr === "defesaGk" || action.attr === "defesaFalta") && state.keeperAngle?.side === "human"
            ? state.keeperAngle.modifier
            : 0;
    return totalRoll(faces, skillBonus(sheet.skillId, attr, state.sector, action.kind === "shot" && action.placed) + angle, () => sample)
        .total;
}

import { withRpBanner } from "./actionBanners";
export function rpActionMessage(text: string) {
    return withRpBanner(rpActionEmbed(text), text);
}
