import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonInteraction,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    ModalSubmitInteraction,
    StringSelectMenuInteraction,
} from "discord.js";
import { randomUUID } from "node:crypto";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import DreemyClient from "../client";
import { ADMIN_MONEY_MAX } from "../config/economy";
import { NPC_DEFAULT_CONST, starsFromCreationRoll } from "../config/rp";
import { rollDie } from "../rp/dice";
import { parseDice, parseTrained } from "../rp/store";
import { emptyDice } from "../rp/types";
import { audit } from "../security/audit";
import { isAdminInteraction, isDiscordSnowflake } from "../security/authorization";
import { COLORS, MESSAGES, brandFooter, denyText, formatMoney, okText } from "../ui/theme";
import { clearPlayerFromLineup } from "./economyManager";
import { formatMatchLine, listMatchesForUser, listRecentMatches } from "./matchHistory";
import { cards2client } from "./playersManager";
import { ADMIN_ACTIONS, ADMIN_CANCEL_PREFIX, ADMIN_CONFIRM_PREFIX, ADMIN_MODAL_PREFIX, adminModalFor, type AdminAction } from "./adminUi";

const DENIED = "Você não tem permissão para usar este painel neste servidor.";
const CONFIRMATION_TTL_MS = 10 * 60_000;
const MAX_PENDING_CONFIRMATIONS = 500;

type PendingAdminAction =
    | { kind: "matchReset"; targetId: string | null }
    | { kind: "sheetReset"; targetId: string }
    | { kind: "matchRemove"; matchId: string }
    | { kind: "playerRemove"; targetId: string; cardId: string };

const pendingConfirmations = new Map<string, { actorId: string; action: PendingAdminAction; expiresAt: number }>();

function createConfirmation(actorId: string, action: PendingAdminAction): string {
    const now = Date.now();
    for (const [token, pending] of pendingConfirmations) {
        if (pending.expiresAt <= now) pendingConfirmations.delete(token);
    }
    while (pendingConfirmations.size >= MAX_PENDING_CONFIRMATIONS) {
        const oldest = pendingConfirmations.keys().next().value;
        if (oldest === undefined) break;
        pendingConfirmations.delete(oldest);
    }
    const token = randomUUID();
    pendingConfirmations.set(token, { actorId, action, expiresAt: now + CONFIRMATION_TTL_MS });
    return token;
}

function parseAddRemove(raw: string): boolean | null {
    const value = raw.trim().toLowerCase();
    if (["adicionar", "adiciona", "add"].includes(value)) return true;
    if (["remover", "remove"].includes(value)) return false;
    return null;
}

function confirmRow(confirmId: string, cancelId: string): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(confirmId).setLabel("Confirmar").setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(cancelId).setLabel("Cancelar").setStyle(ButtonStyle.Secondary),
    );
}

/** Seleção de ação no painel /admin: abre o modal da ação ou executa direto. */
export async function handleAdminSelect(client: DreemyClient, interaction: StringSelectMenuInteraction): Promise<void> {
    if (!isAdminInteraction(interaction)) {
        await interaction.reply({ content: denyText(DENIED), flags: MessageFlags.Ephemeral });
        return;
    }
    const action = interaction.values[0] as AdminAction;
    if (!(action in ADMIN_ACTIONS)) {
        await interaction.reply({ content: denyText("Ação inválida."), flags: MessageFlags.Ephemeral });
        return;
    }
    const modal = adminModalFor(action);
    if (modal) {
        await interaction.showModal(modal);
        return;
    }
    // catalogo_recarregar: sem input, executa na hora.
    try {
        await cards2client(client);
        await audit(client, { actorId: interaction.user.id, action: "catalog.reload", details: { total: client.catalog.all.length } });
        await interaction.reply({
            content: okText(`Catálogo recarregado: ${client.catalog.all.length} jogadores.`),
            flags: MessageFlags.Ephemeral,
        });
    } catch (error) {
        console.error("[admin] falha ao recarregar catálogo:", error);
        await interaction.reply({
            content: denyText("Não foi possível recarregar os jogadores agora. Tente novamente mais tarde."),
            flags: MessageFlags.Ephemeral,
        });
    }
}

/** Envio dos modais do painel /admin. */
export async function handleAdminModal(client: DreemyClient, interaction: ModalSubmitInteraction): Promise<void> {
    if (!isAdminInteraction(interaction)) {
        await interaction.reply({ content: denyText(DENIED), flags: MessageFlags.Ephemeral });
        return;
    }
    const action = interaction.customId.slice(ADMIN_MODAL_PREFIX.length) as AdminAction;
    const actorId = interaction.user.id;
    const field = (id: string) => interaction.fields.getTextInputValue(id).trim();

    try {
        // Ações destrutivas: pedem confirmação por botão antes de executar.
        if (action === "partida_resetar" || action === "ficha_resetar") {
            const targetId = field("usuario");
            if (action === "ficha_resetar" && !isDiscordSnowflake(targetId)) {
                await interaction.reply({ content: denyText("ID de usuário inválido.") });
                return;
            }
            if (action === "partida_resetar" && targetId && !isDiscordSnowflake(targetId)) {
                await interaction.reply({ content: denyText("ID de usuário inválido.") });
                return;
            }
            const target = targetId || "all";
            const pendingAction: PendingAdminAction =
                action === "partida_resetar"
                    ? { kind: "matchReset", targetId: target === "all" ? null : target }
                    : { kind: "sheetReset", targetId: target };
            const token = createConfirmation(actorId, pendingAction);
            const question =
                action === "partida_resetar"
                    ? `Apagar ${target === "all" ? "todo o histórico de partidas" : `o histórico de <@${target}>`}?`
                    : `Resetar a ficha de <@${target}> e removê-la do clube? Se for dona, o cargo passa ao membro mais antigo; sem outros membros, o clube e os jogos em aberto serão encerrados.`;
            await interaction.reply({
                content: `⚠️ **Confirma?** ${question}`,
                components: [confirmRow(`${ADMIN_CONFIRM_PREFIX}${token}`, `${ADMIN_CANCEL_PREFIX}${token}`)],
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const done = async (message: string): Promise<void> => {
            await interaction.editReply({ content: okText(message) });
        };
        const fail = async (message: string): Promise<void> => {
            await interaction.editReply({ content: denyText(message) });
        };

        if (action === "blacklist") {
            const targetId = field("usuario");
            if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
            const add = parseAddRemove(field("acao"));
            if (add === null) return fail("Ação inválida: use adicionar ou remover.");
            const updated = await client.prisma.dreemycards_users.updateMany({ where: { id: targetId }, data: { blacklist: add } });
            if (updated.count === 0) return fail("Este usuário não possui um time criado.");
            await audit(client, { actorId, action: add ? "blacklist.add" : "blacklist.remove", targetId });
            return done(add ? "Usuário adicionado à blacklist." : "Usuário removido da blacklist.");
        }

        if (action === "money") {
            const targetId = field("usuario");
            if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
            const add = parseAddRemove(field("acao"));
            if (add === null) return fail("Ação inválida: use adicionar ou remover.");
            const amountRaw = field("quantidade");
            if (!/^\d+$/.test(amountRaw)) return fail("Quantidade inválida.");
            const amount = BigInt(amountRaw);
            if (amount < 1n || amount > BigInt(ADMIN_MONEY_MAX)) return fail(`Quantidade fora do limite (1 a ${ADMIN_MONEY_MAX}).`);
            const updated = add
                ? await client.prisma.dreemycards_users.updateMany({ where: { id: targetId }, data: { money: { increment: amount } } })
                : await client.prisma.dreemycards_users.updateMany({
                      where: { id: targetId, money: { gte: amount } },
                      data: { money: { decrement: amount } },
                  });
            if (updated.count === 0) {
                const exists = await client.prisma.dreemycards_users.count({ where: { id: targetId } });
                return fail(exists ? "Saldo insuficiente para remover esse valor." : "Este usuário não possui um time criado.");
            }
            await audit(client, { actorId, action: `money.${add ? "add" : "remove"}`, targetId, details: { amount } });
            return done(`${add ? "Adicionado" : "Removido"} ${formatMoney(amount)}.`);
        }

        if (action === "player") {
            const targetId = field("usuario");
            if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
            const add = parseAddRemove(field("acao"));
            if (add === null) return fail("Ação inválida: use adicionar ou remover.");
            const cardId = field("carta");
            const user = await client.prisma.dreemycards_users.findUnique({ where: { id: targetId } });
            if (!user) return fail("Este usuário não possui um time criado.");
            if (!client.catalog.byId.has(cardId)) return fail("Esta ID não existe no catálogo.");
            if (add) {
                if (user.elenco.includes(cardId)) return fail("Este usuário já possui este jogador no elenco.");
                await client.prisma.dreemycards_users.update({ where: { id: targetId }, data: { elenco: { push: cardId } } });
            } else {
                if (!user.elenco.includes(cardId)) return fail("Este usuário não possui este jogador no elenco.");
                const token = createConfirmation(actorId, { kind: "playerRemove", targetId, cardId });
                await interaction.editReply({
                    content: `⚠️ **Confirma?** Remover **${client.catalog.byId.get(cardId)?.nome ?? cardId}** do elenco de <@${targetId}>? A carta também sairá da escalação.`,
                    components: [confirmRow(`${ADMIN_CONFIRM_PREFIX}${token}`, `${ADMIN_CANCEL_PREFIX}${token}`)],
                });
                return;
            }
            await audit(client, { actorId, action: `player.${add ? "add" : "remove"}`, targetId, details: { cardId } });
            return done("A ação foi concluída com sucesso.");
        }

        if (action === "partida_remover") {
            const matchId = field("partida");
            const exists = await client.prisma.dreemycards_matches.findUnique({ where: { uuid: matchId }, select: { uuid: true } });
            if (!exists) return fail("Não existe partida com esse ID.");
            const token = createConfirmation(actorId, { kind: "matchRemove", matchId });
            await interaction.editReply({
                content: `⚠️ **Confirma?** Remover a partida \`${matchId}\` do histórico?`,
                components: [confirmRow(`${ADMIN_CONFIRM_PREFIX}${token}`, `${ADMIN_CANCEL_PREFIX}${token}`)],
            });
            return;
        }

        if (action === "partida_listar") {
            const targetId = field("usuario");
            if (targetId && !isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
            const matches = targetId ? await listMatchesForUser(client, targetId, 10) : await listRecentMatches(client, 10);
            if (matches.length === 0) return fail("Não há partidas para listar.");
            const lines = matches.map((match) => `\`${match.uuid}\`\n${formatMatchLine(match)}`).join("\n\n");
            const embed = new EmbedBuilder()
                .setTitle(targetId ? `Partidas de <@${targetId}>` : "Últimas partidas")
                .setColor(COLORS.brand)
                .setDescription(lines.slice(0, 4096))
                .setFooter(brandFooter(client, "Admin"));
            await interaction.editReply({ embeds: [embed] });
            return;
        }

        if (action === "agendar") {
            const club = await client.prisma.dreemyrp_clubs.findUnique({ where: { name: field("clube") } });
            if (!club) return fail("Clube não encontrado.");
            let npcConst = NPC_DEFAULT_CONST;
            const constRaw = field("constante");
            if (constRaw) {
                if (!/^\d+$/.test(constRaw)) return fail("Constante inválida.");
                npcConst = Number.parseInt(constRaw, 10);
                if (npcConst < 0 || npcConst > 5) return fail("A constante do NPC precisa ficar entre 0 e 5.");
            }
            const fixture = await client.prisma.dreemyrp_fixtures.create({
                data: {
                    competition: field("campeonato"),
                    round: field("rodada"),
                    clubId: club.uuid,
                    npcName: field("adversario"),
                    npcConst,
                    createdBy: actorId,
                },
            });
            await audit(client, { actorId, action: "rp.schedule", details: { fixture: fixture.uuid } });
            return done(`Jogo agendado \`${fixture.uuid}\`. O clube inicia com \`/partida iniciar\`.`);
        }

        if (action === "wo") {
            const id = field("id");
            const live = await client.prisma.dreemyrp_lives.findUnique({ where: { uuid: id } });
            if (!live) return fail("Jogo ao vivo não encontrado.");
            const state = live.state as Record<string, unknown>;
            state.phase = "ended";
            state.endedReason = "wo";
            await client.prisma.dreemyrp_lives.update({ where: { uuid: id }, data: { state: state as InputJsonValue } });
            await client.prisma.dreemyrp_fixtures.update({ where: { uuid: live.fixtureId }, data: { status: "wo" } });
            await audit(client, { actorId, action: "rp.wo", targetId: id });
            return done("W.O. aplicado.");
        }

        if (action === "lesao") {
            const targetId = field("usuario");
            if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
            const gamesRaw = field("jogos");
            if (!/^\d+$/.test(gamesRaw)) return fail("Quantidade de jogos inválida.");
            const games = Number.parseInt(gamesRaw, 10);
            if (games < 0 || games > 20) return fail("Jogos fora do limite (0 a 20).");
            const sheet = await client.prisma.dreemyrp_sheets.findUnique({ where: { discordId: targetId } });
            if (!sheet) return fail("Sem ficha.");
            await client.prisma.dreemyrp_sheets.update({ where: { uuid: sheet.uuid }, data: { injuryGames: games } });
            parseDice(sheet.dice);
            await audit(client, { actorId, action: "rp.injury", targetId, details: { games } });
            return done(`Lesão de <@${targetId}>: ${games} jogo(s).`);
        }

        return fail("Ação desconhecida.");
    } catch (error) {
        console.error(`[admin] falha em ${action}:`, error);
        const payload = { content: denyText(MESSAGES.generic) };
        if (interaction.deferred || interaction.replied) await interaction.editReply(payload);
        else await interaction.reply(payload);
    }
}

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

        if (action.kind === "sheetReset") {
            const fintas = starsFromCreationRoll(rollDie(12));
            const reset = await client.prisma.$transaction(
                async (tx) => {
                    const sheet = await tx.dreemyrp_sheets.findUnique({ where: { discordId: action.targetId } });
                    if (!sheet) return null;

                    let clubEffect: "none" | "left" | "transferred" | "closed" = "none";
                    const membership = await tx.dreemyrp_members.findFirst({
                        where: { discordId: action.targetId, leftAt: null },
                        orderBy: { joinedAt: "desc" },
                    });
                    if (membership) {
                        const club = await tx.dreemyrp_clubs.findUnique({ where: { uuid: membership.clubId } });
                        if (club?.ownerId === action.targetId) {
                            const successor = await tx.dreemyrp_members.findFirst({
                                where: { clubId: club.uuid, discordId: { not: action.targetId }, leftAt: null },
                                orderBy: { joinedAt: "asc" },
                            });
                            if (successor) {
                                await tx.dreemyrp_clubs.update({ where: { uuid: club.uuid }, data: { ownerId: successor.discordId } });
                                await tx.dreemyrp_members.updateMany({
                                    where: { clubId: club.uuid, discordId: action.targetId, leftAt: null },
                                    data: { leftAt: new Date(), role: "player" },
                                });
                                await tx.dreemyrp_members.update({ where: { uuid: successor.uuid }, data: { role: "owner" } });
                                await tx.dreemyrp_invites.updateMany({
                                    where: { clubId: club.uuid, fromId: action.targetId, status: "pending" },
                                    data: { status: "cancelled" },
                                });
                                clubEffect = "transferred";
                            } else {
                                const lives = await tx.dreemyrp_lives.findMany({ where: { clubId: club.uuid } });
                                for (const live of lives) {
                                    const state = live.state as Record<string, unknown>;
                                    await tx.dreemyrp_lives.update({
                                        where: { uuid: live.uuid },
                                        data: { state: { ...state, phase: "ended", endedReason: "cancelled" } as InputJsonValue },
                                    });
                                }
                                await tx.dreemyrp_fixtures.updateMany({
                                    where: { clubId: club.uuid, status: { in: ["open", "live"] } },
                                    data: { status: "cancelled" },
                                });
                                await tx.dreemyrp_invites.updateMany({
                                    where: { clubId: club.uuid, status: "pending" },
                                    data: { status: "cancelled" },
                                });
                                await tx.dreemyrp_members.updateMany({
                                    where: { clubId: club.uuid, leftAt: null },
                                    data: { leftAt: new Date() },
                                });
                                await tx.dreemyrp_clubs.delete({ where: { uuid: club.uuid } });
                                clubEffect = "closed";
                            }
                        } else {
                            await tx.dreemyrp_members.updateMany({
                                where: { clubId: membership.clubId, discordId: action.targetId, leftAt: null },
                                data: { leftAt: new Date() },
                            });
                            clubEffect = "left";
                        }
                    }

                    const before = `d${parseDice(sheet.dice).chute} chute · ${parseTrained(sheet.trained).length} treinos · ${sheet.fintas}★ · ${sheet.xp} XP`;
                    const next = await tx.dreemyrp_sheets.update({
                        where: { uuid: sheet.uuid },
                        data: {
                            position: "mc",
                            dice: emptyDice() as unknown as InputJsonValue,
                            fintas,
                            skillId: null,
                            trained: [],
                            xp: 0,
                            xpDay: "",
                            xpToday: 0,
                            lastOfficialAt: null,
                            injuryGames: 0,
                            respecs: 0,
                            officialStreak: 0,
                            stats: {} as InputJsonValue,
                        },
                    });
                    return { before, next, sheet, clubEffect };
                },
                { isolationLevel: "Serializable" },
            );
            if (!reset) {
                await interaction.editReply({ content: denyText("Sem ficha."), components: [] });
                return;
            }
            await audit(client, {
                actorId: interaction.user.id,
                action: "rp.sheet.reset",
                targetId: action.targetId,
                details: {
                    before: {
                        position: reset.sheet.position,
                        skillId: reset.sheet.skillId,
                        trained: reset.sheet.trained,
                        xp: reset.sheet.xp,
                        fintas: reset.sheet.fintas,
                    },
                    after: {
                        position: reset.next.position,
                        skillId: reset.next.skillId,
                        trained: reset.next.trained,
                        xp: reset.next.xp,
                        fintas: reset.next.fintas,
                    },
                    clubEffect: reset.clubEffect,
                },
            });
            const clubMessage = {
                none: "sem clube associado",
                left: "removido do clube",
                transferred: "cargo de dono transferido para o membro mais antigo; jogador removido do clube",
                closed: "clube sem outros membros encerrado e jogos em aberto cancelados",
            }[reset.clubEffect];
            const resultEmbed = new EmbedBuilder()
                .setColor(COLORS.neutral)
                .setTitle("*Ficha resetada*")
                .setDescription(
                    [
                        `> *Ficha de <@${action.targetId}> resetada.*`,
                        `> *Antes: ${reset.before}.*`,
                        "> *Agora: atributos em d12, sem treinos, XP, lesão, sequência ou visual salvo.*",
                        "> *Use `/ficha` para escolher posição e habilidade novamente.*",
                        `> *Clube: ${clubMessage}.*`,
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
            if (published) await interaction.deleteReply().catch(() => undefined);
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
        await interaction.editReply({ content: denyText(MESSAGES.generic), embeds: [], components: [] });
    }
}
