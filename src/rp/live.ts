import type DreemyClient from "../client";
import { parseState } from "./store";
import { liveStreetMatchFor, streetLiveId, streetStateOf } from "./streetMatch";
import type { MatchState } from "./types";

export async function liveForUser(
    client: DreemyClient,
    discordId: string,
): Promise<{ liveId: string; state: MatchState; clubId: string; street?: boolean } | null> {
    const street = await liveStreetMatchFor(client, discordId);
    const streetState = street ? streetStateOf(street) : null;
    if (street && streetState) return { liveId: streetLiveId(street.uuid), state: streetState, clubId: "", street: true };
    const member = await client.prisma.dreemyrp_members.findFirst({ where: { discordId, leftAt: null } });
    if (!member) return null;
    const live = await client.prisma.dreemyrp_lives.findFirst({
        where: { clubId: member.clubId, state: { path: ["phase"], not: "ended" } },
        orderBy: { updatedAt: "desc" },
    });
    if (!live) return null;
    const state = parseState(live.state);
    if (!state) return null;
    if (state.bridgeStreetId) {
        const row = await client.prisma.dreemyrp_street_matches.findUnique({ where: { uuid: state.bridgeStreetId } });
        const saved = row ? streetStateOf(row) : null;
        if (!row || row.status !== "live" || !saved || saved.phase === "ended") return null;
        return { liveId: streetLiveId(row.uuid), state: saved, clubId: member.clubId, street: true };
    }
    if (state.phase === "ended") return null;
    return { liveId: live.uuid, state, clubId: member.clubId };
}
