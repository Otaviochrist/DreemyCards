import { createHash } from "node:crypto";
import type {
    dreemycompetitions_editions as Edition,
    dreemycompetitions_fixtures as Fixture,
    dreemycompetitions_participants as Participant,
} from "@prisma/client";
import { configOf, validateConfig } from "./config";
import { SERIE_A_CLUBS } from "../config/serieA";

export const SETUP_STEPS = ["clubes", "regras", "vagas", "premios"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export type Workflow = {
    version?: 1;
    confirmed: SetupStep[];
    activeRound: number;
    closedRound: number;
    revision: number;
    finalOrder?: string[];
};
export function workflowOf(value: unknown): Workflow {
    return { confirmed: [], activeRound: 0, closedRound: 0, revision: 0, ...(value as Partial<Workflow> | null) };
}
export function signature(value: unknown): string {
    return createHash("sha256")
        .update(JSON.stringify(value, (_key, item) => (typeof item === "bigint" ? item.toString() : item)))
        .digest("hex")
        .slice(0, 16);
}
export const isComplete = (f: Pick<Fixture, "status">) => ["done", "wo", "cancelled"].includes(f.status);
export function roundBlockers(games: Fixture[], current: number, last: number, humanTeams: Set<string>): Fixture[] {
    return games.filter(
        (g) =>
            !isComplete(g) &&
            g.round <= current &&
            (g.round < current || current === last || !humanTeams.has(g.homeId) || !humanTeams.has(g.awayId)),
    );
}
export function publicationProblems(e: Edition, teams: Participant[]): string[] {
    const problems: string[] = [];
    const workflow = workflowOf(e.workflow),
        config = configOf(e.config);
    for (const step of SETUP_STEPS) if (!workflow.confirmed.includes(step)) problems.push(`Confirme a etapa ${step}.`);
    try {
        validateConfig(config);
    } catch (error) {
        problems.push((error as Error).message);
    }
    if (teams.length < 2 || teams.length > 20) problems.push("São necessários de 2 a 20 clubes.");
    if (config.preset === "brasileirao" && (teams.length !== 20 || SERIE_A_CLUBS.some((name) => !teams.some((t) => t.name === name))))
        problems.push("O Brasileirão exige os 20 clubes brasileiros do modelo.");
    if (teams.some((t) => !Number.isInteger(t.npcConst) || t.npcConst < 0 || t.npcConst > 5))
        problems.push("Forças devem ficar entre 0 e 5.");
    if (config.prizes.some((p) => p.position > teams.length) || config.zones.some((z) => z.to > teams.length))
        problems.push("Há prêmio ou vaga fora da tabela.");
    if (!e.channelId) problems.push("Escolha o canal de jogos e tabela.");
    return problems;
}
