import { EmbedBuilder } from "discord.js";
import { readMatchState, readStreetState } from "../rp/stateJson";
import type { InputJsonValue } from "@prisma/client/runtime/library";
import { financialTransaction } from "../economy/wallet";
import { NPC_DEFAULT_CONST } from "../config/rp";
import { audit } from "../security/audit";
import { isDiscordSnowflake } from "../security/authorization";
import { formatMatchLine, listMatchesForUser, listRecentMatches } from "./matchHistory";
import { COLORS, brandFooter } from "../ui/theme";
import { createConfirmation, confirmRow } from "./adminConfirmations";
import { ADMIN_CONFIRM_PREFIX, ADMIN_CANCEL_PREFIX } from "./adminUi";
import type { AdminModalHandler } from "./adminModalContext";

export const MATCH_MODALS: Record<string, AdminModalHandler> = {
    partida_remover: async ({ client, interaction, actorId, field, fail }) => {
        const matchId = field("partida");
        const exists = await client.prisma.dreemycards_matches.findUnique({ where: { uuid: matchId }, select: { uuid: true } });
        if (!exists) return fail("Não existe partida com esse ID.");
        const token = createConfirmation(actorId, { kind: "matchRemove", matchId });
        await interaction.editReply({
            content: `⚠️ **Confirma?** Remover a partida \`${matchId}\` do histórico?`,
            components: [confirmRow(`${ADMIN_CONFIRM_PREFIX}${token}`, `${ADMIN_CANCEL_PREFIX}${token}`)],
        });
        return;
    },
    partida_listar: async ({ client, interaction, field, fail }) => {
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
    },
    agendar: async ({ client, actorId, field, done, fail }) => {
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
    },
    wo: async ({ client, actorId, field, done }) => {
        const id = field("id");
        await financialTransaction(client.prisma, async (tx) => {
            const live = await tx.dreemyrp_lives.findUnique({ where: { uuid: id } });
            if (!live) throw new Error("Jogo ao vivo não encontrado.");
            const state = readMatchState(live.state, `lives:${live.uuid}`);
            if (!state) throw new Error("Estado da partida inválido.");
            if (state.phase === "ended") throw new Error("Esta partida já foi encerrada.");
            const ended = { ...state, phase: "ended", endedReason: "wo" };
            if (typeof state.bridgeStreetId === "string") {
                const row = await tx.dreemyrp_street_matches.findUnique({ where: { uuid: state.bridgeStreetId } });
                if (!row || row.status !== "live") throw new Error("Partida já encerrada ou indisponível.");
                const streetState = readStreetState(row.state, `street:${row.uuid}`);
                if (!streetState) throw new Error("Estado da partida inválido.");
                await tx.dreemyrp_street_matches.update({
                    where: { uuid: row.uuid },
                    data: {
                        status: "done",
                        state: {
                            ...streetState,
                            phase: "ended",
                            endedReason: "wo",
                            pendingAction: null,
                            pendingControllerId: null,
                            pendingSide: null,
                            pendingSince: null,
                        } as unknown as InputJsonValue,
                    },
                });
            }
            await tx.dreemyrp_lives.update({ where: { uuid: id }, data: { state: ended as unknown as InputJsonValue } });
            await tx.dreemyrp_fixtures.update({ where: { uuid: live.fixtureId }, data: { status: "wo" } });
        });
        await audit(client, { actorId, action: "rp.wo", targetId: id });
        return done("W.O. aplicado.");
    },
};
