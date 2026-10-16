import type { dreemycompetitions_fixtures as Fixture } from "@prisma/client";
import { roundBlockers } from "../src/competitions/workflowState";
import { simulateScore, SIMULATION_CHANCES } from "../src/competitions/simulation";
import { handleCompetitionWizard } from "../src/controllers/competitionWizard";
import { MessageFlags, type ButtonInteraction } from "discord.js";
import type DreemyClient from "../src/client";

jest.mock("../src/security/authorization", () => ({
    isAdminInteraction: jest.fn(() => false),
    isUserBlacklisted: jest.fn(async () => false),
}));
const game = (round: number, homeId = "human1", awayId = "human2", status = "scheduled") => ({ round, homeId, awayId, status }) as Fixture;
const humans = new Set(["human1", "human2"]);
it("permits one round of delay only for two human clubs and blocks older pendencies", () => {
    const now = game(21),
        bot = game(21, "human1", "bot"),
        old = game(20),
        done = game(20, "human1", "bot", "done");
    expect(roundBlockers([now, bot, old, done], 21, 38, humans)).toEqual([bot, old]);
    expect(roundBlockers([now], 22, 38, humans)).toEqual([now]);
});
it("requires every fixture in the final round to be settled", () => {
    const pending = game(38),
        done = game(38, "human1", "human2", "done");
    expect(roundBlockers([pending, done], 38, 38, humans)).toEqual([pending]);
});
it.each([0, 1, 2, 3, 4, 5])("matches approved outcome probabilities for difference %s without home advantage", (difference) => {
    for (const favoriteHome of [true, false]) {
        const counts = [0, 0, 0];
        for (let percentile = 0; percentile < 100; percentile++) {
            let step = 0;
            const score = simulateScore(favoriteHome ? difference : 0, favoriteHome ? 0 : difference, () =>
                step++ === 0 ? (percentile + 0.5) / 100 : 0.3,
            );
            if (score.homeGoals === score.awayGoals) counts[1]++;
            else if (score.homeGoals > score.awayGoals === favoriteHome) counts[0]++;
            else counts[2]++;
            expect(Number.isInteger(score.homeGoals) && Number.isInteger(score.awayGoals)).toBe(true);
        }
        expect(counts).toEqual([...SIMULATION_CHANCES[difference]]);
    }
});
it("rejects invalid strengths before drawing a result", () => {
    expect(() => simulateScore(-1, 0)).toThrow();
    expect(() => simulateScore(6, 0)).toThrow();
    expect(() => simulateScore(1.5, 0)).toThrow();
});
it("rejects unauthorized wizard interactions before reading or mutating a competition", async () => {
    const reply = jest.fn();
    const i = { guildId: "guild", user: { id: "user" }, customId: "admin:flow:confirm:token:-:-", reply } as unknown as ButtonInteraction;
    await handleCompetitionWizard({ prisma: {} } as DreemyClient, i);
    expect(reply).toHaveBeenCalledWith({ content: expect.stringContaining("staff"), flags: MessageFlags.Ephemeral });
});
