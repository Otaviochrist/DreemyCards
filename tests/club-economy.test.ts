import { budgetForClub, nextPayrollDate } from "../src/config/clubEconomy";
import { validateWages } from "../src/economy/clubs";
import { SERIE_A_CLUBS } from "../src/config/serieA";

describe("controle salarial", () => {
    it("limita soma de contratos e salário do dono, inclusive em renovação", () => {
        expect(() => validateWages(30_000n, 25_000n, 5_000n, false)).not.toThrow();
        expect(() => validateWages(30_000n, 25_000n, 5_001n, false)).toThrow("teto");
        expect(() => validateWages(30_000n, 0n, 12_000n, true)).not.toThrow();
        expect(() => validateWages(30_000n, 0n, 12_001n, true)).toThrow("40%");
        expect(() => validateWages(30_000n, 0n, -1n, false)).toThrow("negativo");
    });
    it("tem orçamento explícito para os vinte clubes de 2026", () => {
        expect(SERIE_A_CLUBS).toHaveLength(20);
        expect(SERIE_A_CLUBS.reduce((sum, name) => sum + budgetForClub(name).weeklyWageCap, 0n)).toBe(685_000n);
        expect(budgetForClub("Flamengo").transferBalance).toBe(1_000_000n);
        expect(budgetForClub("Remo").weeklyWageCap).toBe(20_000n);
    });
});

describe("folha segunda-feira São Paulo", () => {
    it("respeita virada local em UTC-3 e não antecipa contrato assinado na segunda", () => {
        expect(nextPayrollDate(new Date("2026-10-12T02:59:59Z")).toISOString()).toBe("2026-10-12T03:00:00.000Z");
        expect(nextPayrollDate(new Date("2026-10-12T03:00:00Z")).toISOString()).toBe("2026-10-19T03:00:00.000Z");
        expect(nextPayrollDate(new Date("2026-10-09T18:00:00Z")).toISOString()).toBe("2026-10-12T03:00:00.000Z");
    });
});
