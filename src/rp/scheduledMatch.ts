import { CLUB_HUMANS_MIN } from "../config/rp";
import { randomUUID } from "node:crypto";
import type { Prisma, dreemyrp_fixtures } from "@prisma/client";
import type DreemyClient from "../client";
import { financialTransaction } from "../economy/wallet";
import { applyFitness } from "./engine";
import { parseDice, parseTrained } from "./store";
import { newNarration } from "./narration";
import { withStreetBots } from "./streetRoster";
import { streetKickoffState, type SheetView } from "./types";

/** New scheduled games share the same persisted engine, NPCs and disputes as competitions. */
export async function startScheduledMatch(
    client: DreemyClient,
    fixture: dreemyrp_fixtures,
    captain: string,
    guildId: string,
    channelId: string,
) {
    return financialTransaction(client.prisma, async (tx) => {
        const current = await tx.dreemyrp_fixtures.findUnique({ where: { uuid: fixture.uuid } });
        const club = await tx.dreemyrp_clubs.findUnique({ where: { uuid: fixture.clubId } });
        if (!current || current.status !== "open" || !club || club.ownerId !== captain)
            throw new Error("Agendamento indisponível ou capitão alterado.");
        const roster = await tx.dreemyrp_members.findMany({ where: { clubId: club.uuid, leftAt: null } });
        const players = roster.map((m) => m.discordId);
        const friendly = current.competition === "Amistoso";
        if (!friendly && roster.length < CLUB_HUMANS_MIN) throw new Error(`Mínimo de ${CLUB_HUMANS_MIN} pessoas no clube.`);
        const requested = friendly && current.round.startsWith("casa:") ? current.round.split("|")[0].slice(5).split(",") : players;
        const rows = await tx.dreemyrp_sheets.findMany({ where: { discordId: { in: players.filter((id) => requested.includes(id)) } } });
        const eligible = rows.filter((s) => s.injuryGames === 0);
        const ids = eligible.map((s) => s.discordId);
        if (!ids.includes(captain) || ids.length > 7) throw new Error("Escalação inválida: capitão apto e no máximo 7 humanos.");
        const active = await tx.dreemyrp_street_matches.findFirst({
            where: { status: { in: ["lobby", "live"] }, OR: [{ homePlayers: { hasSome: ids } }, { awayPlayers: { hasSome: ids } }] },
        });
        if (active) throw new Error("Um jogador escalado já está em outro amistoso.");
        const other = await tx.dreemyrp_fixtures.findFirst({ where: { clubId: club.uuid, status: "live" } });
        if (other) throw new Error("Seu clube já está em outra partida.");
        const sheets: SheetView[] = eligible.map((s) => ({
            id: s.uuid,
            discordId: s.discordId,
            position: s.position as SheetView["position"],
            dice: applyFitness(parseDice(s.dice), s.officialStreak),
            fintas: s.fintas,
            skillId: s.skillId as SheetView["skillId"],
            trained: parseTrained(s.trained),
        }));
        for (const s of sheets)
            await tx.dreemyrp_sheets.update({ where: { uuid: s.id }, data: { dice: s.dice as unknown as Prisma.InputJsonValue } });
        const uuid = randomUUID();
        const state = withStreetBots(streetKickoffState(current.uuid, captain, "npc:away", ids, [], current.npcConst), sheets);
        state.guildId = guildId;
        state.playerSheets = Object.fromEntries(sheets.map((s) => [s.discordId, s]));
        state.narration = newNarration(ids, []);
        state.clubFixture = {
            fixtureId: current.uuid,
            clubId: club.uuid,
            resting: rows.filter((s) => s.injuryGames > 0).map((s) => s.discordId),
            reward: !friendly,
        };
        state.overviewContext = { guildId, channelId, homeName: club.name, awayName: current.npcName };
        await tx.dreemyrp_street_matches.create({
            data: {
                uuid,
                challengerId: captain,
                homeCaptain: captain,
                awayCaptain: "npc:away",
                homePlayers: ids,
                awayPlayers: [],
                npcConst: current.npcConst,
                channelId,
                status: "live",
                state: state as unknown as Prisma.InputJsonValue,
            },
        });
        const legacy = await tx.dreemyrp_lives.create({
            data: {
                fixtureId: current.uuid,
                clubId: club.uuid,
                state: { ...state, bridgeStreetId: uuid } as unknown as Prisma.InputJsonValue,
            },
        });
        await tx.dreemyrp_fixtures.update({ where: { uuid: current.uuid }, data: { status: "live", liveId: legacy.uuid } });
        return { uuid, legacyId: legacy.uuid, state };
    });
}
