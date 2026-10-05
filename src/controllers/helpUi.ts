import { EmbedBuilder, StringSelectMenuOptionBuilder } from "discord.js";
import { version } from "../../package.json";
import { BRAND, COLORS } from "../ui/theme";

export const HELP_PAGES = {
    inicio: {
        name: "Início",
        value: "Monte seu elenco com cartas, escale o time e dispute partidas ao vivo contra outros jogadores.\nEscolha uma página no menu.",
    },
    comecar: {
        name: "Começar",
        value: "`/registrar` cria o seu time.\n`/pack` abre packs: o diário é grátis a cada 24h.\n`/obter` dá uma carta a cada 30 minutos.\n`/money` mostra o saldo.",
    },
    jogo: {
        name: "Jogo",
        value: "`/elenco` mostra a coleção, com filtros e páginas.\n`/position auto` escala os melhores; `/position set` escolhe posição a posição.\n`/time` mostra o campo; `/match @usuario` desafia alguém.\n`/historico` lista os últimos resultados.",
    },
    loja: {
        name: "Loja",
        value: "`/shop mostrar|comprar|vender` com sugestões enquanto você digita (nome ou ID).\nCartas repetidas de packs e do `/obter` viram dinheiro automaticamente.",
    },
    extra: {
        name: "Extra",
        value: "[GitHub — flaxeey](https://github.com/flaxeeydeveloper)\n[GitHub — christ](https://github.com/otaviochrist)",
    },
    rp: {
        name: "RP",
        value: "`/ficha criar|ver|treinar` · `/clube` · `/amistoso @capitão constante` · `/partida iniciar|status`\nUse `/partida status` para ver placar, posse, próxima ação, rodízio, defesa pendente e lesões.\nAmistoso de rua: sem clube; cada capitão convida até 7 (vagas viram NPC) e os dois clicam Pronto. O defensor do setor reage com `/defender` em 3 min.\nNa bola: `/passe` `/correr` `/dominar` `/chute` `/drible` `/cabeceio`\nDefesa: `/defender` `/goleiro` `/bola-parada`\nStaff: `/rp-admin agendar`",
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
