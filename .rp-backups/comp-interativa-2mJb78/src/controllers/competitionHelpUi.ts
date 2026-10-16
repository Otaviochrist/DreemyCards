import { ActionRowBuilder, AttachmentBuilder, EmbedBuilder, StringSelectMenuBuilder } from "discord.js";
import path from "node:path";
import { version } from "../../package.json";

export const COMPETITION_PANEL_MS = 10 * 60_000;
export const COMPETITION_PANEL_COLOR = 0xc89b3c;
export const COMPETITION_PANEL_IMAGE = "competicao-banner.png";
export const COMPETITION_HELP_PAGES = {
    inicio: {
        label: "Início",
        emoji: "🏆",
        summary: "Seu guia para acompanhar e disputar competições",
        description: "Escolha uma opção no menu abaixo para entender o comando e seus campos.",
        fields: [
            {
                name: "Acompanhar",
                value: "`listar` encontra competições.\n`ver` abre a classificação.\n`jogos` mostra calendário e rodadas.\n`jogo` consulta uma partida específica.",
            },
            {
                name: "Participar",
                value: "`escalar` confirma os humanos do clube.\n`vagas` consulta destinos conquistados.\n`ordem-penaltis` organiza os cobradores.\n`penalti` permite cobrar ou defender na disputa.",
            },
            {
                name: "Antes de começar",
                value: "Crie sua ficha em `/ficha` e entre em um clube. Para acompanhar a tabela e os jogos, basta escolher uma competição publicada. As ações de capitão exigem o responsável do clube.",
            },
        ],
    },
    listar: {
        label: "Encontrar competições",
        emoji: "🔎",
        summary: "Veja as edições disponíveis no servidor",
        description: "Mostra as competições do servidor, suas temporadas, situação e identificação.",
        fields: [
            { name: "Como usar", value: "`/campeonato listar`" },
            { name: "Campos", value: "Nenhum campo obrigatório." },
            {
                name: "Próximo passo",
                value: "Use a identificação da edição em `ver`, `jogos` ou `vagas`. Você também pode selecionar a competição pelas sugestões desses comandos.",
            },
        ],
    },
    ver: {
        label: "Classificação",
        emoji: "📊",
        summary: "Confira a tabela da competição",
        description: "Abre a classificação, os pontos e as faixas de classificação da edição escolhida.",
        fields: [
            { name: "Como usar", value: "`/campeonato ver id:<competição>`" },
            {
                name: "id — competição",
                value: "Escolha a edição nas sugestões do Discord. Este campo identifica a competição inteira, não uma partida.",
            },
            { name: "Quem pode usar", value: "Todos os jogadores podem consultar competições publicadas." },
        ],
    },
    jogos: {
        label: "Calendário e rodadas",
        emoji: "📅",
        summary: "Encontre adversários, datas e IDs dos jogos",
        description: "Mostra os confrontos e as rodadas da competição escolhida.",
        fields: [
            { name: "Como usar", value: "`/campeonato jogos id:<competição>`" },
            {
                name: "id — competição",
                value: "Selecione a edição que deseja acompanhar. O calendário mostra os IDs das partidas para consultar um jogo ou enviar uma escalação.",
            },
            { name: "Próximo passo", value: "Para ver o andamento de um confronto, use `/campeonato jogo` com o ID daquela partida." },
        ],
    },
    jogo: {
        label: "Detalhes da partida",
        emoji: "⚽",
        summary: "Consulte o status e a escalação de um confronto",
        description:
            "Mostra os clubes, a situação da partida e a escalação. Durante o jogo, também informa o andamento e a disputa de pênaltis quando houver.",
        fields: [
            { name: "Como usar", value: "`/campeonato jogo id:<partida>`" },
            {
                name: "id — partida",
                value: "Selecione o jogo nas sugestões. Aqui o ID é do confronto, e não da competição. Você o encontra em `/campeonato jogos`.",
            },
            {
                name: "Durante a partida",
                value: "Use `/partida status` para consultar a posse e a próxima ação. Os lances usam os comandos de bola habituais do RP.",
            },
        ],
    },
    escalar: {
        label: "Escalação",
        emoji: "👕",
        summary: "Capitão: envie os jogadores e confirme prontidão",
        description:
            "O capitão escala de 1 a 7 humanos do próprio clube. NPCs completam as vagas. Ambos os lados precisam estar prontos para iniciar.",
        fields: [
            { name: "Como usar", value: "`/campeonato escalar jogo:<partida> jogadores:<IDs ou menções> confirmar:true`" },
            { name: "jogo", value: "Escolha a partida que será disputada." },
            {
                name: "jogadores",
                value: "Informe os IDs ou menções dos humanos separados por vírgula. Inclua você se também for jogar. Todos precisam de ficha, vínculo com o clube e condições de jogar.",
            },
            {
                name: "confirmar",
                value: "`false` salva a escalação sem marcar prontidão. `true` confirma que seu time está pronto. Os dois capitães precisam confirmar dentro do prazo de 10 minutos; vale a data agendada da partida.",
            },
        ],
    },
    vagas: {
        label: "Vagas e destinos",
        emoji: "🎟️",
        summary: "Consulte as vagas conquistadas pelos clubes",
        description:
            "Mostra as vagas e os destinos registrados para os clubes da edição, como classificação para outra competição ou mudança de divisão.",
        fields: [
            { name: "Como usar", value: "`/campeonato vagas id:<competição>`" },
            { name: "id — competição", value: "Selecione a edição de origem das vagas." },
            {
                name: "Quando aparece",
                value: "As faixas da tabela mostram a previsão. Os destinos conquistados são confirmados no encerramento da competição.",
            },
        ],
    },
    "ordem-penaltis": {
        label: "Ordem dos pênaltis",
        emoji: "📋",
        summary: "Capitão: defina a sequência de cobradores",
        description: "Antes da primeira cobrança, o capitão confirma a ordem dos humanos aptos. NPCs restantes completam a sequência.",
        fields: [
            { name: "Como usar", value: "`/campeonato ordem-penaltis jogo:<partida> jogadores:<IDs em ordem>`" },
            { name: "jogo", value: "Escolha a partida que está na fase de disputa de pênaltis." },
            {
                name: "jogadores",
                value: "Liste todos os humanos não expulsos do time, uma única vez cada, na ordem de cobrança. Separe os IDs ou menções por vírgula. A ordem só pode mudar antes da primeira cobrança.",
            },
            {
                name: "Próximo passo",
                value: "Quando os dois capitães confirmarem a ordem, o cobrador da vez usa `/campeonato penalti` com a ação Cobrar.",
            },
        ],
    },
    penalti: {
        label: "Cobrar ou defender pênalti",
        emoji: "🥅",
        summary: "Faça sua ação durante a disputa de pênaltis",
        description:
            "Este comando é para a disputa de pênaltis que decide a partida. Siga a vez do cobrador ou do goleiro e clique em Rolar quando o bot pedir.",
        fields: [
            {
                name: "Como usar",
                value: "`/campeonato penalti jogo:<partida> acao:Cobrar`\n`/campeonato penalti jogo:<partida> acao:Defender`",
            },
            { name: "jogo", value: "Selecione a partida que está na disputa de pênaltis." },
            {
                name: "acao",
                value: "**Cobrar:** somente o cobrador da vez.\n**Defender:** somente o goleiro designado, após a cobrança.\nHumanos precisam clicar em Rolar; NPCs respondem automaticamente.",
            },
            {
                name: "Pênalti durante o jogo",
                value: "Para uma penalidade marcada no tempo normal ou na prorrogação, use `/bola-parada tipo:Pênalti`.",
            },
        ],
    },
} as const;
export type CompetitionHelpPage = keyof typeof COMPETITION_HELP_PAGES;
export function isCompetitionHelpPage(value: string): value is CompetitionHelpPage {
    return Object.prototype.hasOwnProperty.call(COMPETITION_HELP_PAGES, value);
}
export function competitionHelpEmbed(mention: string, page: CompetitionHelpPage = "inicio"): EmbedBuilder {
    const item = COMPETITION_HELP_PAGES[page];
    return new EmbedBuilder()
        .setTitle(`🏆 ᴅʀᴇᴇᴍʏ ᴄʜᴀᴍᴘɪᴏɴꜱ · Competições`)
        .setColor(COMPETITION_PANEL_COLOR)
        .setDescription(`*Seu painel de competições, ${mention}.*\n\n> *${item.emoji} **${item.label}** — ${item.description}*`)
        .addFields(
            item.fields.map((field) => ({
                name: `***${field.name}***`,
                value: field.value
                    .split("\n")
                    .map((line) => `> *${line}*`)
                    .join("\n"),
            })),
        )
        .setImage(`attachment://${COMPETITION_PANEL_IMAGE}`)
        .setFooter({ text: `v${version} · painel dos jogadores · menu disponível por 10 minutos` });
}
export function competitionHelpMenu(customId: string, page: CompetitionHelpPage = "inicio") {
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder("Escolha o que deseja fazer na competição")
            .addOptions(
                Object.entries(COMPETITION_HELP_PAGES).map(([value, item]) => ({
                    label: item.label,
                    description: item.summary,
                    emoji: item.emoji,
                    value,
                    default: value === page,
                })),
            ),
    );
}
export function competitionHelpBanner(): AttachmentBuilder {
    return new AttachmentBuilder(path.resolve(__dirname, "../../assets/competition", COMPETITION_PANEL_IMAGE), {
        name: COMPETITION_PANEL_IMAGE,
    });
}
