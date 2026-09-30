import { TEAM_CHANCE_CAP, TEAM_CHANCE_FLOOR, chooseTeamBySkill, teamActionChance } from "../src/controllers/matchController";

describe("teamActionChance", () => {
    it("gives 50% to equal teams", () => {
        expect(teamActionChance(800, 800)).toBeCloseTo(0.5);
    });

    it("gives 50% when both teams have zero skill", () => {
        expect(teamActionChance(0, 0)).toBe(0.5);
    });

    it("favours the stronger team", () => {
        expect(teamActionChance(858, 770)).toBeGreaterThan(0.5);
        expect(teamActionChance(770, 858)).toBeLessThan(0.5);
    });

    it("clamps between floor and cap", () => {
        expect(teamActionChance(1000, 1)).toBe(TEAM_CHANCE_CAP);
        expect(teamActionChance(1, 1000)).toBe(TEAM_CHANCE_FLOOR);
    });

    it("treats negative skill as zero", () => {
        expect(teamActionChance(-50, 100)).toBe(TEAM_CHANCE_FLOOR);
    });
});

describe("chooseTeamBySkill", () => {
    it("returns team 0 when the roll is below the chance", () => {
        expect(chooseTeamBySkill(800, 800, () => 0.1)).toBe(0);
    });

    it("returns team 1 when the roll is above the chance", () => {
        expect(chooseTeamBySkill(800, 800, () => 0.9)).toBe(1);
    });
});
