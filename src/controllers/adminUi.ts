import {
    ActionRowBuilder,
    EmbedBuilder,
    ModalBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    TextInputBuilder,
    TextInputStyle,
} from "discord.js";
import { version } from "../../package.json";
import { BRAND, COLORS } from "../ui/theme";

export const ADMIN_SELECT = "admin:select";
export const ADMIN_MODAL_PREFIX = "admin:modal:";
export const ADMIN_CONFIRM_PREFIX = "admin:confirm:";
export const ADMIN_CANCEL_PREFIX = "admin:cancel:";
export const ADMIN_PANEL_MS = 600_000;

export const ADMIN_ACTIONS = {
    economia_temporada: { label: "Temporada financeira", description: "Abrir ou encerrar temporada e contratos" },
    economia_janela: { label: "Janela de transferências", description: "Abrir ou fechar negociações entre clubes" },
    economia_aporte: { label: "Aporte ao clube", description: "Adicionar verba de transferências com motivo" },
    economia_relatorio: { label: "Relatório econômico", description: "Circulação, emissão e histórico financeiro" },
    blacklist: { label: "Blacklist", description: "Adicionar ou remover usuário da blacklist" },
    money: { label: "Dinheiro", description: "Adicionar ou remover dinheiro de um usuário" },
    player: { label: "Cartas", description: "Adicionar ou remover carta do elenco de um usuário" },
    partida_listar: { label: "Listar partidas", description: "Listar as últimas partidas gravadas" },
    partida_remover: { label: "Remover partida", description: "Remover uma partida do histórico pelo ID" },
    partida_resetar: { label: "Resetar histórico", description: "Apagar o histórico de partidas (pede confirmação)" },
    agendar: { label: "Agendar jogo", description: "Agendar jogo oficial do RP contra clube NPC" },
    wo: { label: "Aplicar W.O.", description: "Encerrar um jogo ao vivo do RP em W.O." },
    lesao: { label: "Ajustar lesão", description: "Ajustar os jogos de lesão de um jogador" },
    ficha_resetar: { label: "Resetar ficha", description: "Zerar dados e treinos da ficha (pede confirmação)" },
    catalogo_recarregar: { label: "Recarregar catálogo", description: "Recarregar os jogadores do catálogo em memória" },
} as const;

export type AdminAction = keyof typeof ADMIN_ACTIONS;

export function adminEmbed(mention: string): EmbedBuilder {
    return new EmbedBuilder()
        .setTitle(`*${BRAND}*`)
        .setColor(COLORS.neutral)
        .setDescription(`*Painel da staff, ${mention}.\nEscolha uma ação no menu.*`)
        .addFields(
            { name: "***Cartas***", value: "> *Blacklist*\n> *Dinheiro*\n> *Cartas*" },
            { name: "***Partidas***", value: "> *Listar partidas*\n> *Remover partida*\n> *Resetar histórico*" },
            { name: "***RP***", value: "> *Agendar jogo*\n> *Aplicar W.O.*\n> *Ajustar lesão*\n> *Resetar ficha*" },
            { name: "***Finanças do RP***", value: "> *Temporada*\n> *Janela*\n> *Aporte*\n> *Relatório*" },
            { name: "***Catálogo***", value: "> *Recarregar jogadores*" },
        )
        .setFooter({ text: `v${version} · acesso restrito · expira em 10 minutos` });
}

export function adminMenuRow(): ActionRowBuilder<StringSelectMenuBuilder> {
    return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(ADMIN_SELECT)
            .setPlaceholder("Escolha uma ação")
            .addOptions(
                Object.entries(ADMIN_ACTIONS).map(([value, action]) =>
                    new StringSelectMenuOptionBuilder().setLabel(action.label).setDescription(action.description).setValue(value),
                ),
            ),
    );
}

function input(id: string, label: string, required = true, placeholder = ""): ActionRowBuilder<TextInputBuilder> {
    const builder = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(required);
    if (placeholder) builder.setPlaceholder(placeholder);
    return new ActionRowBuilder<TextInputBuilder>().addComponents(builder);
}

function modal(action: AdminAction, title: string, rows: ActionRowBuilder<TextInputBuilder>[]): ModalBuilder {
    return new ModalBuilder().setCustomId(`${ADMIN_MODAL_PREFIX}${action}`).setTitle(title).addComponents(rows);
}

/** Monta o modal da ação; retorna null para ações sem input (execução direta). */
export function adminModalFor(action: AdminAction): ModalBuilder | null {
    switch (action) {
        case "economia_temporada":
            return modal(action, "Temporada financeira", [
                input("acao", "Ação: abrir ou encerrar"),
                input("nome", "Nome da temporada (para abrir)", false),
            ]);
        case "economia_janela":
            return modal(action, "Janela de transferências", [input("acao", "Ação: abrir ou fechar")]);
        case "economia_aporte":
            return modal(action, "Aporte ao clube", [
                input("clube", "Nome exato do clube"),
                input("quantidade", "Valor em reais"),
                input("motivo", "Motivo do aporte"),
            ]);
        case "economia_relatorio":
            return modal(action, "Relatório econômico", [
                input("usuario", "ID do usuário (opcional)", false),
                input("clube", "Nome do clube (opcional)", false),
            ]);
        case "blacklist":
            return modal(action, "Blacklist", [
                input("usuario", "ID do usuário"),
                input("acao", "Ação: adicionar ou remover", true, "adicionar"),
            ]);
        case "money":
            return modal(action, "Dinheiro", [
                input("usuario", "ID do usuário"),
                input("acao", "Ação: adicionar ou remover", true, "adicionar"),
                input("quantidade", "Quantidade em reais", true, "10000"),
                input("motivo", "Motivo do ajuste"),
            ]);
        case "player":
            return modal(action, "Cartas", [
                input("usuario", "ID do usuário"),
                input("acao", "Ação: adicionar ou remover", true, "adicionar"),
                input("carta", "ID da carta"),
            ]);
        case "partida_remover":
            return modal(action, "Remover partida", [input("partida", "ID da partida (uuid)")]);
        case "partida_resetar":
            return modal(action, "Resetar histórico de partidas", [input("usuario", "ID do usuário (vazio = todos)", false)]);
        case "partida_listar":
            return modal(action, "Listar partidas", [input("usuario", "ID do usuário (vazio = todos)", false)]);
        case "agendar":
            return modal(action, "Agendar jogo", [
                input("clube", "Clube humano"),
                input("campeonato", "Campeonato"),
                input("rodada", "Rodada"),
                input("adversario", "Clube NPC adversário"),
                input("constante", "Constante NPC (opcional)", false),
            ]);
        case "wo":
            return modal(action, "Aplicar W.O.", [input("id", "ID do jogo ao vivo")]);
        case "lesao":
            return modal(action, "Ajustar lesão", [
                input("usuario", "ID do usuário"),
                input("jogos", "Jogos restantes (0 a 20)", true, "0"),
            ]);
        case "ficha_resetar":
            return modal(action, "Resetar ficha", [input("usuario", "ID do usuário")]);
        case "catalogo_recarregar":
            return null;
    }
}
