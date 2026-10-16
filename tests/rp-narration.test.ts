import {
    acceptNarrator,
    canControl,
    characterLabel,
    controlledCharacters,
    inviteNarrator,
    newNarration,
    replacePendingController,
} from "../src/rp/narration";
import { actingId, withSelectedActor } from "../src/rp/actorContext";
import { advanceBotAction } from "../src/rp/streetBots";
import { withStreetBots } from "../src/rp/streetRoster";
import { emptyDice, streetKickoffState, type SheetView } from "../src/rp/types";
import { streetCanRepeatRotation, streetDefenderFor, withPending } from "../src/rp/streetEngine";
import { progressShootout } from "../src/competitions/penalties";

const human: SheetView = { id: "sheet-a", discordId: "a", position: "ca", dice: emptyDice(17), fintas: 3, skillId: null, trained: [] };
function match() {
    const s = withStreetBots(streetKickoffState("m", "a", "b", ["a"], ["b"], 3), [human]);
    s.narration = newNarration(s.homePlayers, s.awayPlayers);
    return s;
}
function assigned() {
    const s = match();
    const i = inviteNarrator(s.narration!, "npc:home:0", "outside", "a", 100);
    s.narration = acceptNarrator(i.state, i.token, "outside", 200);
    return s;
}
it("invites without granting control until the designated person accepts", () => {
    const s = match(),
        invitation = inviteNarrator(s.narration!, "npc:home:0", "outside", "a", 100);
    s.narration = invitation.state;
    expect(canControl(s, "outside", "npc:home:0")).toBe(false);
    expect(() => acceptNarrator(invitation.state, invitation.token, "intruder", 200)).toThrow();
    expect(() => acceptNarrator(invitation.state, invitation.token, "outside", 600_101)).toThrow();
    s.narration = acceptNarrator(invitation.state, invitation.token, "outside", 200);
    expect(canControl(s, "outside", "npc:home:0")).toBe(true);
    expect(canControl(s, "outside", "a")).toBe(false);
    expect(() => acceptNarrator(s.narration!, invitation.token, "outside", 201)).toThrow();
});
it("allows several NPCs per narrator and never two narrators per NPC", () => {
    const s = assigned();
    const i = inviteNarrator(s.narration!, "npc:home:1", "outside", "a", 300);
    s.narration = acceptNarrator(i.state, i.token, "outside", 400);
    expect(controlledCharacters(s, "outside")).toEqual(["npc:home:0", "npc:home:1"]);
    const replacement = inviteNarrator(s.narration, "npc:home:0", "new", "a", 500);
    s.narration = replacement.state;
    expect(canControl(s, "outside", "npc:home:0")).toBe(true);
    s.narration = acceptNarrator(s.narration, replacement.token, "new", 600);
    expect(canControl(s, "outside", "npc:home:0")).toBe(false);
    expect(canControl(s, "new", "npc:home:0")).toBe(true);
});
it("rejects accepting an old superseded invitation and controlling both sides", () => {
    const s = assigned();
    const old = inviteNarrator(s.narration!, "npc:home:0", "old", "a", 300);
    const next = inviteNarrator(old.state, "npc:home:0", "new", "a", 400);
    expect(() => acceptNarrator(next.state, old.token, "old", 500)).toThrow();
    const rival = inviteNarrator(next.state, "npc:away:0", "outside", "b", 500);
    expect(() => acceptNarrator(rival.state, rival.token, "outside", 600)).toThrow();
});
it("separates player and NPC expulsions", () => {
    const s = assigned();
    s.narration!.assignments["npc:home:1"] = "a";
    s.discipline = { a: { yellows: 2, sentOff: true }, "npc:home:0": { yellows: 0, sentOff: true } };
    expect(canControl(s, "a", "a")).toBe(false);
    expect(canControl(s, "a", "npc:home:1")).toBe(true);
    expect(canControl(s, "outside", "npc:home:0")).toBe(false);
});
it("preserves pending character and sampled attack when replacing a narrator, including restart", () => {
    let s = assigned();
    s.possession = "npc";
    s = withPending(s, { side: "home", sheet: s.npcRosters!.home[0] }, "b", { kind: "shot", placed: false }, 50);
    s.pendingAction!.attackSample = 0.93;
    expect(s.pendingControllerId).toBe("outside");
    s.narration!.assignments["npc:home:0"] = "new";
    const restored = replacePendingController(JSON.parse(JSON.stringify(s)));
    expect(restored.pendingControllerId).toBe("new");
    expect(restored.pendingDefenderId).toBe("npc:home:0");
    expect(restored.pendingAction).toEqual(s.pendingAction);
    expect(restored.pendingSince).toBe(50);
    delete restored.narration!.assignments["npc:home:0"];
    expect(replacePendingController(restored).pendingControllerId).toBe("npc:home:0");
});
it("does not automate manual allies when their last human is sent off", () => {
    const s = assigned();
    s.discipline = { a: { yellows: 0, sentOff: true } };
    const random = jest.fn(() => 0.9);
    expect(advanceBotAction(s, [], random, 50_000)).toBeNull();
    expect(random).not.toHaveBeenCalled();
});
it("keeps adversarial teams automatic and forbids human narration there", () => {
    const s = withStreetBots(streetKickoffState("m", "a", "", ["a"], [], 3), [human]);
    s.narration = newNarration(s.homePlayers, s.awayPlayers);
    s.possession = "npc";
    expect(s.narration.modes.away).toBe("automatic");
    expect(() => inviteNarrator(s.narration!, "npc:away:0", "a", "a")).toThrow();
    expect(advanceBotAction(s, [human], () => 0.9, 50_000)).not.toBeNull();
});
it("counts NPC characters for rotation and directs a manual NPC goalkeeper to its narrator", () => {
    const s = assigned();
    expect(streetCanRepeatRotation(s, "home")).toBe(false);
    s.possession = "npc";
    const defender = streetDefenderFor({ ...s, competition: { sheets: { a: human } } as never }, [human], "defesaGk");
    expect(defender?.sheet.discordId).toBe("npc:home:0");
    expect(characterLabel("npc:home:1")).toBe("Bot 2 (Casa)");
});
it("isolates selected characters between concurrent asynchronous commands", async () => {
    const results = await Promise.all(
        ["npc:home:0", "a"].map((characterId) =>
            withSelectedActor({ matchId: "m", userId: "a", characterId, revision: 1 }, async () => {
                await Promise.resolve();
                return actingId("a");
            }),
        ),
    );
    expect(results).toEqual(["npc:home:0", "a"]);
    expect(actingId("a")).toBe("a");
});
it("does not automatically kick or save for manually narrated NPCs in a shootout", () => {
    const s = assigned();
    s.phase = "penalties";
    s.competition = {
        fixtureId: "f",
        guildId: "g",
        homeName: "H",
        awayName: "A",
        npcConst: { home: 3, away: 3 },
        sheets: { a: human },
        decisive: true,
        extraTime: false,
        baseline: { home: 0, away: 0 },
        shootout: {
            orders: { home: ["npc:home:0"], away: ["npc:away:0"] },
            ready: { home: true, away: true },
            kicks: [],
            pending: null,
            winner: null,
            since: 1,
        },
    };
    const random = jest.fn(() => 0.9);
    expect(progressShootout(s, random)).toBe(false);
    s.competition.shootout!.pending = { side: "away", kicker: "npc:away:0", shot: 12, since: 1 };
    expect(progressShootout(s, random)).toBe(false);
    expect(random).not.toHaveBeenCalled();
});
