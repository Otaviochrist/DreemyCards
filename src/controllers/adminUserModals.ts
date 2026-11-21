import { audit } from "../security/audit";
import { isDiscordSnowflake, setUserBlacklisted } from "../security/authorization";
import { createConfirmation, confirmRow, parseAddRemove } from "./adminConfirmations";
import { ADMIN_CONFIRM_PREFIX, ADMIN_CANCEL_PREFIX } from "./adminUi";
import type { AdminModalHandler } from "./adminModalContext";

export const USER_MODALS: Record<string, AdminModalHandler> = {
    blacklist: async ({ client, actorId, field, done, fail }) => {
        const targetId = field("usuario");
        if (!isDiscordSnowflake(targetId)) return fail("ID de usuário inválido.");
        const add = parseAddRemove(field("acao"));
        if (add === null) return fail("Ação inválida: use adicionar ou remover.");
        const changed = await setUserBlacklisted(client.prisma, targetId, add, actorId);
        if (!changed) return fail(add ? "Este usuário já está na blacklist." : "Este usuário não está na blacklist.");
        await audit(client, { actorId, action: add ? "blacklist.add" : "blacklist.remove", targetId });
        return done(add ? "Usuário adicionado à blacklist." : "Usuário removido da blacklist.");
    },
    player: async ({ client, interaction, actorId, field, done, fail }) => {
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
    },
};
