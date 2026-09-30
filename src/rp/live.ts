import type DreemyClient from "../client";
import { parseState } from "./store";
import type { MatchState } from "./types";

export async function liveForUser(
    client: DreemyClient,
    discordId: string,
): Promise<{ liveId: string; state: MatchState; clubId: string } | null> {
    const member = await client.prisma.dreemyrp_members.findFirst({ where: { discordId, leftAt: null } });
    if (!member) return null;
    const live = await client.prisma.dreemyrp_lives.findFirst({ where: { clubId: member.clubId } });
    if (!live) return null;
    return { liveId: live.uuid, state: parseState(live.state), clubId: member.clubId };
}
