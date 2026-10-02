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
    const live = await client.prisma.dreemyrp_lives.findFirst({ where: { clubId: member.clubId } });
    if (!live) return null;
    return { liveId: live.uuid, state: parseState(live.state), clubId: member.clubId };
}
