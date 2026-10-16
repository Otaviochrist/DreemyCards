import { EmbedBuilder, StringSelectMenuOptionBuilder } from "discord.js";
import { version } from "../../package.json";
import { BRAND, COLORS } from "../ui/theme";

export const HELP_PAGES = {
    competicoes: {
        name: "Competições",
        value: "`/competicao` abre o painel dos jogadores com menu e explicação de cada campo.\n\n`/campeonato listar` mostra as edições do servidor.\n`/campeonato ver` abre a tabela; `/campeonato jogos` mostra rodadas e IDs dos jogos.\nO capitão usa `/campeonato escalar` para confirmar os humanos do clube; NPC completam as vagas. Depois, os comandos de bola e `/partida status` funcionam normalmente.\n\nNo empate decisivo, a edição define se haverá prorrogação. Para a disputa: `/campeonato ordem-penaltis` e `/campeonato penalti`.\n\nA staff cria e configura pelo `/admin` → Gerenciar competições (também disponível em `/campeonato-admin`): participantes, regras, faixas, destinos, prêmios, datas, resultados e encerramento. Publicação, próxima fase e premiação exigem prévia e confirmação. `/campeonato vagas` mostra classificações e rebaixamentos conquistados.",
    },
    inicio: {
        name: "Início",
        value: "**Comece pelo RP**\n1. Use `/ficha` e escolha *Criar ficha*.\n2. Escolha sua posição e habilidade.\n3. Use `/clube assumir` para entrar em um clube disponível ou peça um convite.\n4. Quando a staff agendar um jogo para o clube, use `/partida iniciar`.\n\nAs outras páginas explicam o RP e o sistema de cartas.",
    },
    comecar: {
        name: "Ficha",
        value: "`/ficha` abre o menu da ficha. Escolha *Criar ficha*, depois uma posição e uma habilidade. A vantagem inicial depende da posição: ela aumenta um dado de d12 para d13 e já ocupa 1 dos 3 espaços de treino. A posição fica fixa depois de criar. Treinos elevam dados até d17; no chute colocado, o limite é d16. Habilidades somam +1 no chute normal ou +2 no colocado.\n\nApós criar, entre em um clube com `/clube assumir` ou aceite um convite. Partidas oficiais dependem de agendamento da staff.",
    },
    cartas: {
        name: "Cartas",
        value: "`/registrar` cria seu time de cartas.\n`/pack` abre os pacotes; o pack diário é grátis a cada 24h.\n`/obter` dá uma carta a cada 1 hora.\n`/money` mostra seu saldo.",
    },
    jogo: {
        name: "Partidas de cartas",
        value: "`/elenco` mostra sua coleção.\n`/position auto` escala os melhores; `/position set` define uma posição; `/position reset` libera uma posição.\n`/time` mostra seu campo.\n`/match` desafia alguém para uma partida de cartas; `/historico` mostra os últimos resultados.",
    },
    loja: {
        name: "Loja",
        value: "`/shop mostrar|comprar|vender` com sugestões enquanto você digita (nome ou ID).\nCartas repetidas de packs e do `/obter` viram dinheiro automaticamente.",
    },
    finanças: {
        name: "Finanças",
        value: "Cada carteira começa com R$ 10 mil, uma única vez. `/money` mostra o saldo pessoal; packs, cartas e redistribuição usam esse saldo. Revendas devolvem cerca de 1% do preço da loja.\n\n`/clube financeiro` mostra o orçamento. O dono oferece contratos em `/clube convidar`; jogador aceita pelo ID. Transferências exigem comprador, vendedor e jogador, dentro da janela da staff. `/clube propostas` lista negociações. Salários vencem às segundas, durante a temporada. O dono pode receber até 40% do teto. Verba de transferências não pode virar salário.",
    },
    extra: {
        name: "Extra",
        value: "[GitHub — flaxeey](https://github.com/flaxeeydeveloper)\n[GitHub — christ](https://github.com/otaviochrist)",
    },
    rp: {
        name: "RP",
        value: "`/clube ver` consulta seu clube. Use `/clube assumir nome:<clube>` para assumir um clube disponível. Donos podem convidar com `/clube convidar usuario:<jogador> salario:<valor>`; compartilhe o ID gerado para a pessoa entrar com `/clube aceitar id:<id>`.\n`/partida iniciar` começa o jogo aberto do clube; `/partida status` mostra o andamento. A staff precisa agendar cada jogo.\n\n`/amistoso desafiado:<jogador> constante:<0–5>` inicia um amistoso sem clube. Após aceitar, os capitães podem convidar jogadores e marcar seus times como prontos; vagas restantes são preenchidas por NPCs.\n\nPara testar sozinho: `/partida testar` escolhe setor e situação contra NPC, sem XP ou lesões; `/partida encerrar-teste` encerra. Precisa apenas de ficha.\n\nDurante a partida: `/passe`, `/correr`, `/dominar`, `/drible`, `/cabeceio`, `/chute`, `/goleiro`, `/defender` e `/bola-parada`.",
    },
} as const;

export type HelpPage = keyof typeof HELP_PAGES;

export function helpEmbed(mention: string, page: HelpPage = "inicio"): EmbedBuilder {
    const body = HELP_PAGES[page];
    return new EmbedBuilder()
        .setTitle(BRAND)
        .setColor(COLORS.neutral)
        .setDescription(`Bem-vindo à ajuda, ${mention}.`)
        .addFields({ name: body.name, value: body.value })
        .setFooter({ text: `v${version} · nunca pedimos sua senha` });
}

export function helpMenuOptions(active: HelpPage = "inicio") {
    return (Object.keys(HELP_PAGES) as HelpPage[]).map((key) =>
        new StringSelectMenuOptionBuilder()
            .setLabel(HELP_PAGES[key].name)
            .setValue(key)
            .setDefault(key === active),
    );
}
