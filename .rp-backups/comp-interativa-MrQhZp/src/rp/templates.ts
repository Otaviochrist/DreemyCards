import type { MatchState } from "./types";

export function narrate(state: MatchState, line: string): string {
    const clock = `${state.half > 2 ? "PR" : "T"}${state.half > 2 ? state.half - 2 : state.half} ${state.offensiveThisHalf}/${state.actionsPerHalf ?? 21} · setor ${state.sector}/7`;
    const score = `${state.humanGoals}–${state.npcGoals}`;
    const posse = state.possession === "human" ? "posse nossa" : "posse do NPC";
    const extra = state.needsControl ? " · precisa dominar/cabecear" : "";
    const dead = state.deadBall ? ` · bola parada: ${state.deadBall}` : "";
    const last = state.lastAttack
        ? " · ÚLTIMO LANCE — ataque em conclusão"
        : state.offensiveThisHalf === (state.actionsPerHalf ?? 21) - 1
          ? " · próximo lance é o último"
          : "";
    const end = state.phase === "ended" ? ` · fim (${state.endedReason ?? "—"})` : "";
    return `**${score}** · ${clock} · ${posse}${extra}${dead}${last}${end}\n${line}`;
}

export const LINES = {
    passOk: (kind: string, roll: number) => `Passe ${kind} conecta (${roll}).`,
    passOut: (roll: number) => `O passe escapa (${roll}). Lateral.`,
    intercept: (roll: number, block: number) => `Interceptação (${roll} vs bloqueio ${block}).`,
    runFail: (roll: number) => `Travou na condução (${roll}). Perde a bola.`,
    runOk: (roll: number) => `Conduziu (${roll}) e avança. Vem o drible.`,
    dribbleWin: (roll: number) => `Passou do marcador (${roll}).`,
    dribbleLose: (a: number, b: number) => `Perdeu o drible (${a} vs ${b}), mas o setor já tinha avançado.`,
    controlOk: (roll: number) => `Dominou (${roll}).`,
    controlFail: (roll: number) => `A bola sobra (${roll}).`,
    shotGoal: (shot: number, gk: number) => `Gol! Chute ${shot} vs GK ${gk}.`,
    shotCorner: (shot: number, gk: number) => `Escanteio (${shot} vs ${gk}).`,
    shotHeld: (shot: number, gk: number) => `Goleiro segurou (${shot} vs ${gk}).`,
    isolated: () => `Chute isolado. Tiro de meta.`,
    illegal: (why: string) => why,
    wo: () => `W.O.: 24h sem ação ofensiva.`,
    kickoff: () => `Bola no meio (4/7). Quem estiver apto inicia.`,
};
