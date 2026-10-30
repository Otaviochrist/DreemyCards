import { characterLabel } from "../rp/narration";
import type { MatchEvent, MatchState, StreetMatchState, StreetSide, TeamStatistics } from "../rp/types";

export type StatisticValue = { primary: string; secondary?: string; value: number | null };
export type ComparisonStatistic = { key: string; label: string; home: StatisticValue; away: StatisticValue };

const unavailable = (): StatisticValue => ({ primary: "—", value: null });
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function formatCount(value: unknown): string {
    return isCount(value) ? String(value) : "—";
}

export function formatAccuracy(good: unknown, total: unknown): StatisticValue {
    if (!isCount(good) || !isCount(total) || good > total) return unavailable();
    return {
        primary: `${good}/${total}`,
        secondary: total ? `${Math.round((good / total) * 100)}%` : "Sem tentativas",
        value: total ? good : null,
    };
}

function count(value: unknown): StatisticValue {
    return { primary: formatCount(value), value: isCount(value) ? value : null };
}

export function overviewStatistics(state: MatchState): ComparisonStatistic[] {
    const home = state.overview?.teams?.home;
    const away = state.overview?.teams?.away;
    const specifications: { key: keyof TeamStatistics; label: string; total?: keyof TeamStatistics }[] = [
        { key: "shots", label: "Finalizações" },
        { key: "onTarget", label: "No alvo" },
        { key: "saves", label: "Defesas do goleiro" },
        { key: "completedPasses", label: "Passes certos", total: "passes" },
        { key: "wonDribbles", label: "Dribles certos", total: "dribbles" },
        { key: "recoveries", label: "Recuperações" },
        { key: "fouls", label: "Faltas cometidas" },
        { key: "corners", label: "Escanteios cobrados" },
        { key: "yellows", label: "Cartões amarelos" },
        { key: "reds", label: "Cartões vermelhos" },
    ];
    return specifications.map(({ key, label, total }) => ({
        key: total ?? key,
        label,
        home: total ? formatAccuracy(home?.[key], home?.[total]) : count(home?.[key]),
        away: total ? formatAccuracy(away?.[key], away?.[total]) : count(away?.[key]),
    }));
}

export function overviewActionDistribution(state: MatchState): { home: number; away: number } | null {
    const home = state.overview?.teams?.home?.actions;
    const away = state.overview?.teams?.away?.actions;
    if (!isCount(home) || !isCount(away) || home + away === 0) return null;
    // Divide before adding to avoid overflowing an otherwise valid pair of counters.
    const ratio = home >= away ? 1 / (1 + away / home) : home / away / (1 + home / away);
    const percentage = Math.round(ratio * 100);
    return { home: percentage, away: 100 - percentage };
}

export function overviewTeamNames(state: MatchState): Record<StreetSide, string> {
    const name = (value: unknown, fallback: string) => (typeof value === "string" && value.trim() ? value.trim() : fallback);
    return {
        home: name(state.competition?.homeName, name(state.overviewContext?.homeName, "Casa")),
        away: name(state.competition?.awayName, name(state.overviewContext?.awayName, "Fora")),
    };
}

function playerName(state: MatchState, id: string): string {
    const label = state.overview?.labels?.[id];
    if (typeof label === "string" && label.trim()) return label.trim();
    if (/^npc:(home|away):\d+$/.test(id)) return characterLabel(id);
    return id ? `Jogador ${id.slice(-6)}` : "Jogador não informado";
}

export function overviewEventDetails(
    state: MatchState,
    event: MatchEvent,
): { title: string; actor: string; detail?: string; when: string; team: string; side: StreetSide } {
    const titles: Record<MatchEvent["kind"], string> = {
        goal: "Gol",
        yellow: event.secondYellow ? "Segundo amarelo" : "Cartão amarelo",
        red: event.secondYellow ? "Expulsão por segundo amarelo" : "Cartão vermelho",
        foul: "Falta cometida",
        injury: "Lesão",
        penaltyGoal: "Pênalti convertido",
        penaltyMiss: "Pênalti não convertido",
    };
    const period =
        isCount(event.half) && event.half >= 1 && event.half <= 4
            ? event.half <= 2
                ? `${event.half}º tempo`
                : `${event.half - 2}º da prorrogação`
            : "Período não informado";
    const when =
        event.kind === "injury"
            ? "Pós-jogo"
            : event.kind.startsWith("penalty")
              ? `Disputa de pênaltis · cobrança ${formatCount(event.turn)}`
              : `${period} · turno ${formatCount(event.turn)}`;
    const detail =
        event.kind === "goal"
            ? event.assistId
                ? `Assistência: ${playerName(state, event.assistId)}`
                : "Sem assistência"
            : event.kind === "injury"
              ? isCount(event.injuryGames)
                  ? `Afastamento: ${event.injuryGames} ${event.injuryGames === 1 ? "jogo" : "jogos"}`
                  : "Afastamento não informado"
              : undefined;
    return {
        title: titles[event.kind],
        actor: playerName(state, event.actorId),
        ...(detail ? { detail } : {}),
        when,
        team: overviewTeamNames(state)[event.side],
        side: event.side,
    };
}

export function overviewMatchContext(state: MatchState): { type: string; status: string } {
    const clubFixture = (state as Partial<StreetMatchState>).clubFixture;
    const type = state.competition
        ? "Competição"
        : clubFixture
          ? clubFixture.reward
              ? "Partida oficial"
              : "Amistoso de clube"
          : (state as Partial<StreetMatchState>).matchType === "street"
            ? "Amistoso"
            : "Partida RP";
    const status =
        state.phase === "ended"
            ? state.endedReason === "cancelled"
                ? "Cancelada"
                : state.endedReason === "wo"
                  ? "Encerrada por W.O."
                  : "Encerrada"
            : state.phase === "penalties"
              ? "Disputa de pênaltis"
              : state.half > 2
                ? "Prorrogação"
                : "Em andamento";
    return { type, status };
}

export function overviewScore(state: MatchState): { home: string; away: string; penalties: string | null } {
    const shootout = state.competition?.shootout;
    let penalties: string | null = null;
    if (shootout && Array.isArray(shootout.kicks)) {
        const valid = shootout.kicks.every((kick) => (kick.side === "home" || kick.side === "away") && typeof kick.scored === "boolean");
        if (valid)
            penalties = `${shootout.kicks.filter((kick) => kick.side === "home" && kick.scored).length} × ${shootout.kicks.filter((kick) => kick.side === "away" && kick.scored).length}`;
    }
    return { home: formatCount(state.humanGoals), away: formatCount(state.npcGoals), penalties };
}

export function normalizeMomentum(state: MatchState): { seq: number; half: number; turn: number; value: number }[] {
    const points = state.overview?.momentum;
    if (!Array.isArray(points)) return [];
    return points
        .filter(
            (point) =>
                point &&
                isCount(point.seq) &&
                point.seq > 0 &&
                isCount(point.half) &&
                point.half >= 1 &&
                point.half <= 4 &&
                isCount(point.turn) &&
                Number.isFinite(point.value),
        )
        .map((point) => ({
            seq: point.seq,
            half: point.half,
            turn: point.turn,
            value: Math.max(-100, Math.min(100, point.value)),
        }));
}
