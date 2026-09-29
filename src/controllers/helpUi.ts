import { EmbedBuilder, StringSelectMenuOptionBuilder } from "discord.js";
import { version } from "../../package.json";

export const HELP_COLOR = 0x1c1c1c;

export const HELP_PAGES = {
    inicio: {
        name: "Início",
        value:
            "Elenco personalizado, Cards e partida contra outros jogadores ao vivo.\nEscolhe uma página no menu.",
    },
    comecar: {
        name: "Começar",
        value:
            "`/registrar` funda o clube.\n`/pack` abre o envelope — diário e loja estão lá.\n`/money` mostra o saldo.",
    },
    jogo: {
        name: "Jogo",
        value:
            "`/elenco pagina:1` — coleção. O ID fica abaixo do nome.\n`/shop vender` — vende pelo nome ou ID.\n`/time` + `/match` — onze de cada lado.\n`/historico` — últimos resultados.\n`/position reset` — limpa uma posição.",
    },
    extra: {
        name: "Extra",
        value:
            "[GitHub — flaxeey](https://github.com/flaxeeydeveloper)\n[GitHub — christ](https://github.com/otaviochrist)",
    },
} as const;

export type HelpPage = keyof typeof HELP_PAGES;

export function helpEmbed(mention: string, page: HelpPage = "inicio"): EmbedBuilder {
    const body = HELP_PAGES[page];
    return new EmbedBuilder()
        .setTitle("DreemyCards")
        .setColor(HELP_COLOR)
        .setDescription(`Bem-vindo à ajuda, ${mention}.`)
        .addFields({ name: body.name, value: body.value })
        .setFooter({ text: `v${version} · nunca pedimos senha` });
}

export function helpMenuOptions(active: HelpPage = "inicio") {
    return (Object.keys(HELP_PAGES) as HelpPage[]).map((key) =>
        new StringSelectMenuOptionBuilder()
            .setLabel(HELP_PAGES[key].name)
            .setValue(key)
            .setDefault(key === active),
    );
}
