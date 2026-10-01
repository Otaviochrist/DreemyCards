import { PAID_PACKS, priceForOverall } from "../src/config/economy";
import { clearPlayerFromLineup } from "../src/controllers/economyManager";
import { autoLineup, lineupHasPlayer, normalizeLineup } from "../src/controllers/formationController";
import { calculatePlayer, lineupValue } from "../src/controllers/playersManager";
import { formatMoney } from "../src/ui/theme";
import { makeSquad } from "./fixtures";

describe("priceForOverall", () => {
    it.each([
        [59, 0, 0],
        [60, 2_000_000, 500_000],
        [65, 3_500_000, 750_000],
        [69, 4_000_000, 850_000],
        [83, 45_500_000, 5_500_000],
        [99, 1_000_000_000, 150_000_000],
        [105, 1_000_000_000, 150_000_000],
    ])("overall %i compra %i venda %i", (overall, buy, sell) => {
        expect(priceForOverall(overall, "compra")).toBe(buy);
        expect(priceForOverall(overall, "venda")).toBe(sell);
    });

    it("returns 0 for invalid overall", () => {
        expect(priceForOverall(Number.NaN, "compra")).toBe(0);
    });

    it("always sells for less than it buys", () => {
        for (let overall = 60; overall <= 99; overall++) {
            expect(priceForOverall(overall, "venda")).toBeLessThan(priceForOverall(overall, "compra"));
        }
    });
});

describe("calculatePlayer", () => {
    it("accepts overall stored as string", () => {
        expect(calculatePlayer({ overall: "80" }, "compra").value).toBe(27_500_000);
    });

    it("formats in euros", () => {
        expect(calculatePlayer({ overall: 80 }, "venda").format).toBe(formatMoney(3_000_000));
    });
});

describe("lineupValue", () => {
    it("sums buy prices of the lineup", () => {
        const lineup = autoLineup(makeSquad().map((player) => ({ ...player, overall: 70 })));
        expect(lineupValue(lineup)).toBe(11 * 5_000_000);
    });
});

describe("clearPlayerFromLineup", () => {
    it("clears the sold player and keeps the rest", () => {
        const squad = makeSquad();
        const cleared = normalizeLineup(clearPlayerFromLineup(autoLineup(squad), squad[0].id));
        expect(lineupHasPlayer(cleared, squad[0].id)).toBe(false);
        expect(lineupHasPlayer(cleared, squad[1].id)).toBe(true);
    });
});

describe("formatMoney", () => {
    it("handles bigint above 32-bit range", () => {
        expect(formatMoney(5_000_000_000n)).toMatch(/5[.,]000[.,]000[.,]000/);
    });
});

describe("pack config", () => {
    it("has one weight per rarity", () => {
        for (const pack of Object.values(PAID_PACKS)) {
            expect(pack.chances).toHaveLength(5);
            expect(pack.count).toBeGreaterThan(0);
        }
    });
});
