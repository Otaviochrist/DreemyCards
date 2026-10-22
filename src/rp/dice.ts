import {
    DIE_MIN,
    DRIBBLE_STARS,
    MINIMA,
    NPC_DEFAULT_CONST,
    OFF_POSITION_FLOOR,
    OFF_POSITION_PENALTY,
    RP_SKILLS,
    type RpAttr,
    type RpPosition,
    type RpSkillId,
} from "../config/rp";
import { randomInt } from "../functions/random";
import type { DiceMap } from "./types";

export function rollDie(faces: number, random: () => number = Math.random): number {
    const size = Math.max(1, Math.floor(faces));
    return randomInt(1, size, random);
}

export function npcDie(_attackerDie: number, clubConst: number = NPC_DEFAULT_CONST): number {
    return DIE_MIN + Math.min(5, Math.max(0, Math.floor(clubConst)));
}

export function positionDie(die: number, onPosition: boolean): number {
    if (onPosition) return die;
    return Math.max(OFF_POSITION_FLOOR, die - OFF_POSITION_PENALTY);
}

export function skillBonus(skillId: RpSkillId | null, attr: RpAttr, sector?: number, placedShot = false): number {
    if (!skillId) return 0;
    const skill = RP_SKILLS[skillId];
    if (skill.attrs === "lesao") return 0;
    if (skill.attrs === "chute_preciso") {
        return attr === "chute" && placedShot && (sector === 5 || sector === 7) ? skill.bonus : 0;
    }
    if (skillId === "chute_potente") return attr === "chute" && !placedShot ? skill.bonus : 0;
    return skill.attrs.includes(attr) ? skill.bonus : 0;
}

export function effectiveDie(faces: number, bonus = 0): number {
    return Math.max(1, Math.floor(faces + bonus));
}

export function totalRoll(faces: number, bonus: number, random: () => number = Math.random): { raw: number; total: number } {
    const raw = rollDie(effectiveDie(faces, bonus), random);
    return { raw, total: raw };
}

export function hitsMin(total: number, min: number): boolean {
    return total >= min;
}

/** Empate rerola, com teto para não travar testes. Atacante vence no teto. */
export function duelHigher(
    facesA: number,
    facesB: number,
    bonusA = 0,
    bonusB = 0,
    random: () => number = Math.random,
    maxRerolls = 32,
): { winner: "a" | "b"; a: number; b: number } {
    for (let i = 0; i < maxRerolls; i++) {
        const a = totalRoll(facesA, bonusA, random).total;
        const b = totalRoll(facesB, bonusB, random).total;
        if (a !== b) return { winner: a > b ? "a" : "b", a, b };
    }
    const a = totalRoll(facesA, bonusA, random).total;
    const b = totalRoll(facesB, bonusB, random).total;
    return { winner: "a", a, b };
}

export const TIE_REROLL_CAP = 32;

/** Empate rerola os dois lados; no teto, o atacante vence. */
export function breakTie(
    attack: number,
    defense: number,
    reroll: () => { attack: number; defense: number },
    maxRerolls = TIE_REROLL_CAP,
): { attack: number; defense: number; rerolls: number; attackerWins: boolean } {
    let rerolls = 0;
    while (attack === defense && rerolls < maxRerolls) {
        ({ attack, defense } = reroll());
        rerolls++;
    }
    return { attack, defense, rerolls, attackerWins: attack >= defense };
}

export type PassOutcome = "complete" | "intercept" | "out";

export function resolvePass(passTotal: number, passMin: number, blockTotal: number | null): PassOutcome {
    if (blockTotal !== null && blockTotal > passTotal) return "intercept";
    if (passTotal >= passMin) return "complete";
    return "out";
}

export type GkSave = "goal" | "corner" | "held";

/** Empate = escanteio; +1 ou mais = segura. Abaixo = gol. */
export function resolveGk(shotTotal: number, gkTotal: number): GkSave {
    if (gkTotal >= shotTotal + 1) return "held";
    if (gkTotal === shotTotal) return "corner";
    return "goal";
}

export function mirrorSector(sector: number): number {
    return 8 - sector;
}

export function canUseDribble(kind: keyof typeof DRIBBLE_STARS, fintas: number): boolean {
    return fintas >= DRIBBLE_STARS[kind];
}

export function dieFor(dice: DiceMap, attr: RpAttr, onPosition: boolean): number {
    return positionDie(dice[attr], onPosition);
}

export function onNaturalPosition(player: RpPosition, attr: RpAttr): boolean {
    if (player === "gk") return attr === "defesaGk" || attr === "defesaPenalti" || attr === "defesaFalta" || attr === "passe";
    if (player === "zag") return attr === "desarme" || attr === "cabeceio" || attr === "dominio";
    if (player === "mc") return attr === "passe" || attr === "dominio" || attr === "drible" || attr === "correr";
    if (player === "p") return attr === "drible" || attr === "correr" || attr === "chute" || attr === "passe";
    return attr === "chute" || attr === "drible" || attr === "cabeceio";
}

export function shotMin(sector: number, placed: boolean): number | null {
    if (placed) {
        if (sector !== 5) return null;
        return MINIMA.chuteColocado;
    }
    if (sector === 6 || sector === 7) return sector === 7 ? MINIMA.chuteArea : MINIMA.chute;
    return null;
}
