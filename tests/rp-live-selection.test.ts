import type DreemyClient from "../src/client";
import { requireLive } from "../src/rp/play";
import { withSelectedActor } from "../src/rp/actorContext";
import { newNarration } from "../src/rp/narration";
import { withStreetBots } from "../src/rp/streetRoster";
import { streetKickoffState } from "../src/rp/types";

it("loads an external narrator's NPC without needing the narrator's human sheet", async () => {
    const state = withStreetBots(streetKickoffState("m", "a", "b", ["a"], ["b"], 3), []);
    state.guildId = "g";
    state.narration = newNarration(state.homePlayers, state.awayPlayers);
    state.narration.assignments["npc:home:0"] = "outsider";
    state.discipline = { outsider: { yellows: 0, sentOff: true } };
    const client = {
        prisma: { dreemyrp_street_matches: { findUnique: jest.fn(async () => ({ uuid: "m", status: "live", state })) } },
    } as unknown as DreemyClient;
    const result = await withSelectedActor({ matchId: "m", characterId: "npc:home:0", userId: "outsider", revision: 0 }, () =>
        requireLive(client, { user: { id: "outsider" }, guildId: "g" } as never),
    );
    expect("error" in result).toBe(false);
    if (!("error" in result)) {
        expect(result.sheet.discordId).toBe("npc:home:0");
        expect(result.sheet.dice.passe).toBe(15);
        expect(result.liveId).toBe("street:m");
    }
    state.narration.revision++;
    const stale = await withSelectedActor({ matchId: "m", characterId: "npc:home:0", userId: "outsider", revision: 0 }, () =>
        requireLive(client, { user: { id: "outsider" }, guildId: "g" } as never),
    );
    expect("error" in stale).toBe(true);
});
