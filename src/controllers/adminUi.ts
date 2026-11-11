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
import { competitionCreateModal } from "./competitionCreateUi";

export const ADMIN_SELECT = "admin:select";
export const ADMIN_MODAL_PREFIX = "admin:modal:";
export const ADMIN_CONFIRM_PREFIX = "admin:confirm:";
export const ADMIN_CANCEL_PREFIX = "admin:cancel:";
export const ADMIN_PANEL_MS = 600_000;

export const ADMIN_ACTIONS = {
    competicao_criar: { label: "Criar competição", description: "Escolher uma competição predefinida no código" },
    competicao_gerenciar: { label: "Gerenciar competições", description: "Configurar por etapas, rodadas, partidas e encerramento" },
    competicao_npc: { label: "Cadastrar clube NPC", description: "Clube estrangeiro com escudo, sem orçamento" },
    economia_temporada: { label: "Temporada financeira", description: "Abrir ou encerrar a temporada de pagamentos" },
    economia_janela: { label: "Janela de transferências", description: "Abrir ou fechar negociações entre clubes" },
    economia_aporte: { label: "Aporte ao clube", description: "Adicionar verba de transferências com motivo" },
    economia_relatorio: { label: "Relatório econômico", description: "Circulação, emissão e histórico financeiro" },
    blacklist: { label: "Blacklist", description: "Adicionar ou remover usuário da blacklist" },
    money: { label: "Dinheiro", description: "Adicionar ou remover dinheiro de um usuário" },
    player: { label: "Cartas", description: "Adicionar ou remover carta do elenco de um usuário" },
    partida_listar: { label: "Listar partidas", description: "Listar as últimas partidas gravadas" },
    partida_remover: { label: "Remover partida", description: "Remover uma partida do histórico pelo ID" },
    partida_resetar: { label: "Resetar histórico", description: "Apagar o histórico de partidas (pede confirmação)" },
    agendar: { label: "Agendar jogo avulso", description: "Jogo oficial fora de uma competição cadastrada" },
    wo: { label: "Aplicar W.O.", description: "Encerrar um jogo ao vivo do RP em W.O." },
    lesao: { label: "Ajustar lesão", description: "Ajustar os jogos de lesão de um jogador" },
    ficha_encerrar: { label: "Encerrar personagem", description: "Arquivar a ficha e encerrar o personagem (pede confirmação)" },
    ficha_consultar: { label: "Consultar ficha por ID", description: "Consultar ficha ativa ou arquivada em privado" },
    ficha_resetar: { label: "Resetar ficha", description: "Apagar a ficha e permitir um novo personagem (pede confirmação)" },
    catalogo_recarregar: { label: "Recarregar catálogo", description: "Recarregar os jogadores do catálogo em memória" },
    cargos_ids: { label: "Listar IDs de cargos", description: "Copiar nomes e IDs de todos os cargos do servidor" },
    cargos_paises_ids: { label: "Listar IDs de países", description: "Copiar nomes e IDs apenas dos cargos de países" },
} as const;

export type AdminAction = keyof typeof ADMIN_ACTIONS;

const ADMIN_GROUPS = [
    { name: "Competições", actions: ["competicao_criar", "competicao_gerenciar", "competicao_npc"] },
    { name: "Finanças", actions: ["economia_temporada", "economia_janela", "economia_aporte", "economia_relatorio", "money"] },
    { name: "Usuários e cartas", actions: ["blacklist", "player"] },
    { name: "Partidas de cartas", actions: ["partida_listar", "partida_remover", "partida_resetar"] },
    { name: "Roleplay", actions: ["agendar", "wo", "lesao", "ficha_resetar", "ficha_encerrar", "ficha_consultar"] },
    { name: "Catálogo", actions: ["catalogo_recarregar"] },
    { name: "Cargos", actions: ["cargos_ids", "cargos_paises_ids"] },
] satisfies { name: string; actions: AdminAction[] }[];

export function adminEmbed(mention: string): EmbedBuilder {
    const grouped = new Set<AdminAction>(ADMIN_GROUPS.flatMap((group) => group.actions));
    const remaining = (Object.keys(ADMIN_ACTIONS) as AdminAction[]).filter((action) => !grouped.has(action));
    const groups = [...ADMIN_GROUPS, ...(remaining.length ? [{ name: "Outras ações", actions: remaining }] : [])];
    return new EmbedBuilder()
        .setTitle(`*${BRAND}*`)
        .setColor(COLORS.neutral)
        .setDescription(`*Painel da staff, ${mention}.\nEscolha uma das ${Object.keys(ADMIN_ACTIONS).length} ações no menu abaixo.*`)
        .addFields(
            groups.map((group) => ({
                name: `***${group.name}***`,
                value: group.actions
                    .map((action) => `> *${ADMIN_ACTIONS[action].label} — ${ADMIN_ACTIONS[action].description}*`)
                    .join("\n> ㅤ\n"),
            })),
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
        case "competicao_criar":
            return competitionCreateModal(`${ADMIN_MODAL_PREFIX}${action}`);
        case "competicao_npc":
            return modal(action, "Clube estrangeiro NPC", [input("nome", "Nome do clube"), input("escudo", "URL https do escudo")]);
        case "competicao_gerenciar":
            return null;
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
                input("campeonato", "Nome do evento avulso"),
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
        case "ficha_encerrar":
            return modal(action, "Encerrar personagem", [input("usuario", "ID do usuário")]);
        case "ficha_consultar":
            return modal(action, "Consultar ficha", [input("id", "ID interno da ficha ou ID do usuário")]);
        case "ficha_resetar":
            return modal(action, "Resetar ficha", [input("usuario", "ID do usuário")]);
        case "catalogo_recarregar":
        case "cargos_ids":
        case "cargos_paises_ids":
            return null;
    }
}
