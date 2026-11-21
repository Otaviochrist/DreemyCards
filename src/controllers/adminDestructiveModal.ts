import { MessageFlags } from "discord.js";
import { isDiscordSnowflake } from "../security/authorization";
import { denyText } from "../ui/theme";
import { confirmRow, createConfirmation } from "./adminConfirmations";
import { ADMIN_CONFIRM_PREFIX, ADMIN_CANCEL_PREFIX } from "./adminUi";
import type { ModalSubmitInteraction } from "discord.js";
import type DreemyClient from "../client";
import type { PendingAdminAction } from "./adminConfirmations";

/** Ações destrutivas do painel /admin: pedem confirmação por botão antes de executar. Devolve true quando o modal é de uma delas. */
export async function handleDestructiveModal(client: DreemyClient, interaction: ModalSubmitInteraction, action: string): Promise<boolean> {
    if (action !== "partida_resetar" && action !== "ficha_resetar" && action !== "ficha_encerrar") return false;
    const actorId = interaction.user.id;
    const field = (id: string) => interaction.fields.getTextInputValue(id).trim();
    const targetId = field("usuario");
    if (action !== "partida_resetar" && !isDiscordSnowflake(targetId)) {
        await interaction.reply({ content: denyText("ID de usuário inválido.") });
        return true;
    }
    if (action === "partida_resetar" && targetId && !isDiscordSnowflake(targetId)) {
        await interaction.reply({ content: denyText("ID de usuário inválido.") });
        return true;
    }
    const archive = action === "ficha_encerrar";
    const activeSheet =
        action !== "partida_resetar"
            ? await client.prisma.dreemyrp_sheets.findUnique({
                  where: { discordId: targetId },
                  select: { uuid: true, skillId: true },
              })
            : null;
    if (archive && !activeSheet?.skillId) {
        await interaction.reply({ content: denyText("Nenhum personagem ativo para encerrar."), flags: MessageFlags.Ephemeral });
        return true;
    }
    const target = targetId || "all";
    const pendingAction: PendingAdminAction =
        action === "partida_resetar"
            ? { kind: "matchReset", targetId: target === "all" ? null : target }
            : { kind: "sheetReset", targetId: target, archive, sheetId: activeSheet?.uuid };
    const token = createConfirmation(actorId, pendingAction);
    const question =
        action === "partida_resetar"
            ? `Apagar ${target === "all" ? "todo o histórico de partidas" : `o histórico de <@${target}>`}?`
            : `${archive ? "Arquivar a ficha para consulta da staff, sem possibilidade de reativação" : "Apagar definitivamente a ficha, sem arquivá-la"} de <@${target}> e removê-la do clube? Será possível criar outro personagem com um novo sorteio de Promessa. O contrato atual será encerrado. Se for dona, o cargo passa ao membro mais antigo; caso o salário desse sucessor ultrapasse 40% do teto, o contrato dele também será encerrado e precisará ser renegociado. Sem outros membros, o clube e os jogos em aberto serão encerrados.`;
    await interaction.reply({
        content: `⚠️ **Confirma?** ${question}`,
        components: [confirmRow(`${ADMIN_CONFIRM_PREFIX}${token}`, `${ADMIN_CANCEL_PREFIX}${token}`)],
        flags: MessageFlags.Ephemeral,
    });
    return true;
}
