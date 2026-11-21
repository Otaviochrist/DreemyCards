import { resetCharacter } from "../rp/sheetService";
import { closeInfluencer } from "../rp/influencerService";
import { MatchParticipationError } from "../rp/participation";
import { ROLES_PENDING, syncPlayerRoles } from "../rp/playerRoles";
import { ButtonInteraction, EmbedBuilder, MessageFlags } from "discord.js";
import { closeSeason } from "../economy/clubs";
import DreemyClient from "../client";
import { parseDice, parseTrained } from "../rp/store";
import { audit } from "../security/audit";
import { isAdminInteraction } from "../security/authorization";
import { COLORS, MESSAGES, brandFooter, denyText, okText } from "../ui/theme";
import { clearPlayerFromLineup } from "./economyManager";
import { pendingConfirmations } from "./adminConfirmations";
import { ADMIN_CONFIRM_PREFIX, ADMIN_CANCEL_PREFIX } from "./adminUi";

/** Botões de confirmação/cancelamento das ações destrutivas do painel /admin. */
export async function handleAdminButton(client: DreemyClient, interaction: ButtonInteraction): Promise<void> {
    const isCancel = interaction.customId.startsWith(ADMIN_CANCEL_PREFIX);
    const isConfirm = interaction.customId.startsWith(ADMIN_CONFIRM_PREFIX);
    if (!isCancel && !isConfirm) return;

    const prefix = isCancel ? ADMIN_CANCEL_PREFIX : ADMIN_CONFIRM_PREFIX;
    const token = interaction.customId.slice(prefix.length);
    const pending = pendingConfirmations.get(token);
    if (!pending || pending.expiresAt <= Date.now()) {
        pendingConfirmations.delete(token);
        await interaction.reply({
            content: denyText("Esta confirmação expirou. Abra o painel `/admin` novamente."),
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    if (pending.actorId !== interaction.user.id || (!isCancel && !isAdminInteraction(interaction))) {
        await interaction.reply({ content: denyText(MESSAGES.notYourButton), flags: MessageFlags.Ephemeral });
        return;
    }

    if (isCancel) {
        pendingConfirmations.delete(token);
        await interaction.update({ content: okText("Ação cancelada."), components: [] });
        return;
    }

    pendingConfirmations.delete(token);
    await interaction.deferUpdate();
    try {
        const action = pending.action;
        if (action.kind === "seasonClose") {
            const season = await closeSeason(client.prisma, interaction.user.id, action.seasonId);
            await interaction.editReply({
                content: okText(`Temporada ${season.name} encerrada. Contratos da temporada encerrados e despesas liquidadas.`),
                components: [],
            });
            return;
        }
        if (action.kind === "matchReset") {
            const deleted = await client.prisma.dreemycards_matches.deleteMany({
                where: action.targetId ? { OR: [{ challengerId: action.targetId }, { opponentId: action.targetId }] } : {},
            });
            await audit(client, {
                actorId: interaction.user.id,
                action: "match.reset",
                targetId: action.targetId,
                details: { count: deleted.count },
            });
            await interaction.editReply({
                content: okText(
                    action.targetId
                        ? `Histórico de <@${action.targetId}> apagado (${deleted.count} partida(s)).`
                        : `Histórico de partidas apagado (${deleted.count} partida(s)).`,
                ),
                components: [],
            });
            return;
        }

        if (action.kind === "matchRemove") {
            const deleted = await client.prisma.dreemycards_matches.deleteMany({ where: { uuid: action.matchId } });
            if (deleted.count === 0) {
                await interaction.editReply({ content: denyText("A partida não existe mais no histórico."), components: [] });
                return;
            }
            await audit(client, { actorId: interaction.user.id, action: "match.remove", details: { matchId: action.matchId } });
            await interaction.editReply({ content: okText(`Partida \`${action.matchId}\` removida do histórico.`), components: [] });
            return;
        }

        if (action.kind === "playerRemove") {
            const removed = await client.prisma.$transaction(
                async (tx) => {
                    const user = await tx.dreemycards_users.findUnique({
                        where: { id: action.targetId },
                        select: { elenco: true, jogadores: true },
                    });
                    if (!user?.elenco.includes(action.cardId)) return false;
                    await tx.dreemycards_users.update({
                        where: { id: action.targetId },
                        data: {
                            elenco: user.elenco.filter((id) => id !== action.cardId),
                            jogadores: clearPlayerFromLineup(user.jogadores, action.cardId),
                        },
                    });
                    return true;
                },
                { isolationLevel: "Serializable" },
            );
            if (!removed) {
                await interaction.editReply({ content: denyText("O usuário não possui mais essa carta no elenco."), components: [] });
                return;
            }
            await audit(client, {
                actorId: interaction.user.id,
                action: "player.remove",
                targetId: action.targetId,
                details: { cardId: action.cardId },
            });
            await interaction.editReply({ content: okText("Carta removida do elenco e da escalação."), components: [] });
            return;
        }

        if (action.kind === "sheetReset" && !action.sheetId && !action.archive) {
            // Sem ficha de jogador: o alvo pode ser um cadastro de Influencer (serviço próprio, sem sorteio nem clube).
            const closed = await closeInfluencer(client.prisma, interaction.guildId, action.targetId);
            if (!closed.ok) {
                await interaction.editReply({ content: denyText("Sem ficha."), components: [] });
                return;
            }
            await audit(client, { actorId: interaction.user.id, action: "rp.influencer.reset", targetId: action.targetId, details: {} });
            const synced = await syncPlayerRoles(client, interaction.guildId, action.targetId);
            await interaction.editReply({
                content: okText(`Cadastro de Influencer de <@${action.targetId}> apagado.${synced ? "" : ` ${ROLES_PENDING}`}`),
                components: [],
            });
            return;
        }

        if (action.kind === "sheetReset") {
            const reset = await resetCharacter(client.prisma, {
                discordId: action.targetId,
                expectedSheetId: action.sheetId,
                actorId: interaction.user.id,
                guildId: interaction.guildId,
                mode: action.archive ? "archive" : "delete",
            });
            if (!reset) {
                await interaction.editReply({ content: denyText("Sem ficha."), components: [] });
                return;
            }
            await audit(client, {
                actorId: interaction.user.id,
                action: action.archive ? "rp.sheet.archive" : "rp.sheet.reset",
                targetId: action.targetId,
                details: {
                    before: {
                        position: reset.sheet.position,
                        skillId: reset.sheet.skillId,
                        trained: reset.sheet.trained,
                        xp: reset.sheet.xp,
                        fintas: reset.sheet.fintas,
                    },
                    sheetId: reset.sheet.uuid,
                    after: null,
                    clubEffect: reset.clubEffect,
                    successorContractEnded: reset.successorContractEnded,
                },
            });
            const rolesSynced = await syncPlayerRoles(client, interaction.guildId, action.targetId);
            const clubMessage = {
                none: "sem clube associado",
                left: "removido do clube",
                transferred: "cargo de dono transferido para o membro mais antigo; jogador removido do clube",
                closed: "clube sem outros membros encerrado e jogos em aberto cancelados",
            }[reset.clubEffect];
            const resultEmbed = new EmbedBuilder()
                .setColor(COLORS.neutral)
                .setTitle(action.archive ? "*Personagem encerrado*" : "*Ficha resetada*")
                .setDescription(
                    [
                        `> *Ficha de <@${action.targetId}> ${action.archive ? "arquivada" : "resetada"}.*`,
                        `> *Antes: d${parseDice(reset.sheet.dice).chute} chute · ${parseTrained(reset.sheet.trained).length} treinos · ${reset.sheet.fintas}★ · ${reset.sheet.xp} XP.*`,
                        ...(action.archive ? ["> *A ficha anterior só pode ser consultada pela staff.*"] : []),
                        "> *Use `/ficha` → **Criar ficha** para criar outro personagem, com um novo sorteio de Promessa.*",
                        `> *Clube: ${clubMessage}.*`,
                        ...(rolesSynced ? [] : [ROLES_PENDING]),
                        ...(reset.successorContractEnded
                            ? [
                                  `> *O contrato de <@${reset.successorContractEnded}> foi encerrado por ultrapassar o limite salarial do novo dono (40%). Use \`/clube\` → *Contratar ou renovar* para propor um salário dentro do limite.*`,
                              ]
                            : []),
                    ].join("\n\n"),
                )
                .setFooter(brandFooter(client, "Administração"));
            let published = false;
            try {
                await interaction.followUp({ embeds: [resultEmbed], allowedMentions: { parse: [] } });
                published = true;
            } catch (error) {
                console.error("[admin] ficha resetada, mas não foi possível publicar o resultado:", error);
            }
            if (action.archive)
                await interaction.editReply({
                    content: okText(`Personagem encerrado. ID interno: \`${reset.sheet.uuid}\`.${rolesSynced ? "" : ` ${ROLES_PENDING}`}`),
                    embeds: [],
                    components: [],
                });
            else if (published) await interaction.deleteReply().catch(() => undefined);
            else
                await interaction.editReply({
                    content: okText("Ficha resetada, mas a publicação pública falhou. Verifique as permissões do bot neste canal."),
                    embeds: [],
                    files: [],
                    components: [],
                });
        }
    } catch (error) {
        console.error("[admin] falha ao confirmar ação:", error);
        await interaction.editReply({
            content: denyText(
                error instanceof MatchParticipationError
                    ? "Encerre a participação em partida ou lobby antes de resetar ou arquivar a ficha."
                    : MESSAGES.generic,
            ),
            embeds: [],
            components: [],
        });
    }
}
