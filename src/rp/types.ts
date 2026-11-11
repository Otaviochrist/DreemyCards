import { newOverview } from "./matchOverview";
import type { DRIBBLE_STARS, RpAttr, RpPosition, RpSkillId } from "../config/rp";

export type Side = "human" | "npc";

export type StreetSide = "home" | "away";

export type StreetLobbyState = {
    guildId?: string;
    opponentMode?: "npc";
    ready: { home: boolean; away: boolean };
    invited: Record<string, StreetSide>;
    narration?: NarrationState;
};

export type NarrationState = {
    revision: number;
    modes: Record<StreetSide, "manual" | "automatic">;
    assignments: Record<string, string>;
    invitations: Record<string, NarrationInvitation>;
};

export type NarrationInvitation = {
    /** First invited NPC; kept for invitations persisted before batch invites. */
    npcId: string;
    npcIds?: string[];
    userId: string;
    invitedBy: string;
    expiresAt: number;
};

export type DiceMap = Record<RpAttr, number>;

export type SheetView = {
    id: string;
    discordId: string;
    position: RpPosition;
    dice: DiceMap;
    fintas: number;
    skillId: RpSkillId | null;
    trained: RpAttr[];
};

export type ActorRef = { kind: "sheet"; sheetId: string; controllerId: string } | { kind: "npc"; id: string; controllerId: string | null };

export type DeadBall = "throwin" | "goalkick" | "corner" | "fk" | "pen" | "kickoff";

export type MatchPhase = "open" | "await_control" | "await_dribble" | "dead" | "ended" | "penalties";

export type ShootoutState = {
    orders: { home: string[]; away: string[] };
    ready: { home: boolean; away: boolean };
    kicks: { side: StreetSide; kicker: string; scored: boolean; shot: number; save: number }[];
    since: number;
    pending: { side: StreetSide; kicker: string; shot: number; since: number } | null;
    winner: StreetSide | null;
};
export type CompetitionMatchMeta = {
    fixtureId: string;
    guildId: string;
    homeName: string;
    awayName: string;
    crestUrls?: { home?: string; away?: string };
    npcConst: { home: number; away: number };
    sheets: Record<string, SheetView>;
    decisive: boolean;
    extraTime: boolean;
    gkOutSide?: StreetSide;
    baseline: { home: number; away: number };
    shootout?: ShootoutState;
};

export type MatchState = {
    bridgeStreetId?: string;
    guildId?: string;
    legacySettlement?: { completed: boolean; players: string[] };
    overview?: MatchOverview;
    overviewSide?: StreetSide;
    overviewContext?: { guildId: string; channelId: string; homeName: string; awayName: string };
    scheduledId: string;
    sector: number;
    possession: Side;
    humanGoals: number;
    npcGoals: number;
    half: 1 | 2 | 3 | 4;
    actionsPerHalf?: number;
    competition?: CompetitionMatchMeta;
    offensiveThisHalf: number;
    discipline?: Record<string, { yellows: number; sentOff: boolean }>;
    lastFoul?: {
        offenderId: string;
        roll: number;
        kind: "desarme" | "carrinho" | "cabeceio";
        card: "none" | "yellow" | "red";
        secondYellow: boolean;
    };
    advantageFoul?: { offenderId: string; kind: "desarme" | "carrinho" | "cabeceio"; roll: number; card: "none" | "yellow" | "red" };
    ballHolder: ActorRef | null;
    lastActorKey: string | null;
    consecutiveLongPass: boolean;
    avancarStreak: number;
    lastDribble: string | null;
    aerial: boolean;
    hybridReception?: boolean;
    lastAttack?: boolean;
    runStartSector?: number;
    keeperAngle?: { side: Side; modifier: -1 | 0 | 1 };
    gkOut: boolean;
    needsControl: boolean;
    phase: MatchPhase;
    deadBall: DeadBall | null;
    lastActionAt: number;
    npcConst: number;
    endedReason: "fulltime" | "wo" | "cancelled" | null;
};

export type MatchEvent = {
    seq: number;
    half: number;
    turn: number;
    side: StreetSide;
    kind: "goal" | "yellow" | "red" | "foul" | "injury" | "penaltyGoal" | "penaltyMiss";
    actorId: string;
    assistId?: string;
    secondYellow?: boolean;
    injuryGames?: number;
    goalScore?: { home: number; away: number };
    goalNotification?: {
        status: "pending" | "sent" | "failed";
        createdAt: number;
        nextAt: number;
        attempts: number;
        claim?: { token: string; at: number };
        messageId?: string;
        error?: string;
    };
};
export type TeamStatistics = {
    actions: number;
    passes: number;
    completedPasses: number;
    shots: number;
    onTarget: number;
    saves: number;
    dribbles: number;
    wonDribbles: number;
    recoveries: number;
    fouls: number;
    yellows: number;
    reds: number;
    corners: number;
};
export type PlayerActionStatistics = {
    passes: number;
    completedPasses: number;
    shots: number;
    dribbles: number;
    wonDribbles: number;
    tackles: number;
    wonTackles: number;
    shotsFaced: number;
    saves: number;
};
export type MatchOverview = {
    version: 1;
    labels?: Record<string, string>;
    /** Human players only, keyed by Discord ID. */
    players?: Record<string, PlayerActionStatistics>;
    goalNotificationsPending?: boolean;
    partial: boolean;
    teams: Record<StreetSide, TeamStatistics>;
    events: MatchEvent[];
    momentum: { seq: number; half: number; turn: number; value: number }[];
    pressure: Record<StreetSide, number>;
    assist?: { side: StreetSide; fromId: string; toId: string };
    ready?: boolean;
    publication: "pending" | "sent";
    messageId?: string;
    publicationClaim?: { token: string; at: number };
    publicationAttempts?: number;
    publicationNextAt?: number;
    publicationError?: string;
    publicationFailed?: boolean;
    publicationStartedAt?: number;
};

export type StreetMatchState = MatchState & {
    matchType: "street";
    narration?: NarrationState;
    pendingDefenderId?: string;
    npcRosters?: Record<StreetSide, SheetView[]>;
    playerSheets?: Record<string, SheetView>;
    clubFixture?: { fixtureId: string; clubId: string; resting: string[]; reward: boolean };
    lastBotActionAt?: number;
    botDelivery?: {
        id: string;
        kind?: "wo";
        text: string;
        status: "pending" | "sent";
        createdAt: number;
        attempts: number;
        nextAt: number;
        pendingSince?: number;
        claim?: { token: string; at: number };
        messageId?: string;
        error?: string;
    };
    homePlayers: string[];
    awayPlayers: string[];
    homeCaptain: string;
    awayCaptain: string;
    pendingControllerId: string | null;
    pendingSide: StreetSide | null;
    pendingSince: number | null;
    pendingAction: StreetPendingAction | null;
    rolloverOffered: boolean;
};

export type StreetAction =
    | { kind: "pass"; pass: "short" | "long"; targetId?: string }
    | { kind: "run" }
    | { kind: "gkOut" }
    | { kind: "headerSave"; shotTotal: number; source?: "shot" }
    | { kind: "control" }
    | { kind: "dribble"; dribble: keyof typeof DRIBBLE_STARS }
    | { kind: "shot"; placed: boolean }
    | { kind: "header"; header: "chute" | "dominio" | "passe"; targetId?: string }
    | { kind: "setPiece"; piece: "fk" | "pen" | "throwin" | "corner" | "gkLaunch"; targetId?: string };

export type StreetPendingAction = {
    actorId: string;
    action: StreetAction;
    attacker?: SheetView;
    target?: SheetView | null;
    attackSample?: number;
    messageId?: string;
    channelId?: string;
};

export function emptyDice(value = 12): DiceMap {
    return {
        passe: value,
        dominio: value,
        chute: value,
        cobrancaFalta: value,
        drible: value,
        correr: value,
        penalti: value,
        defesaGk: value,
        desarme: value,
        cabeceio: value,
        cavarFalta: value,
        defesaPenalti: value,
        defesaFalta: value,
    };
}

export function actorKey(actor: ActorRef): string {
    return actor.kind === "sheet" ? `s:${actor.sheetId}` : `n:${actor.id}`;
}

export function kickoffState(scheduledId: string, npcConst: number, now = Date.now()): MatchState {
    return {
        scheduledId,
        overview: newOverview(),
        sector: 4,
        possession: "human",
        humanGoals: 0,
        npcGoals: 0,
        half: 1,
        offensiveThisHalf: 0,
        ballHolder: null,
        lastActorKey: null,
        consecutiveLongPass: false,
        avancarStreak: 0,
        lastDribble: null,
        aerial: false,
        gkOut: false,
        needsControl: false,
        phase: "open",
        deadBall: "kickoff",
        lastActionAt: now,
        npcConst,
        endedReason: null,
    };
}

export function streetKickoffState(
    matchId: string,
    homeCaptain: string,
    awayCaptain: string,
    homePlayers: string[],
    awayPlayers: string[],
    npcConst: number,
    now = Date.now(),
): StreetMatchState {
    return {
        ...kickoffState(matchId, npcConst, now),
        matchType: "street",
        homePlayers,
        awayPlayers,
        homeCaptain,
        awayCaptain,
        pendingControllerId: null,
        pendingSide: null,
        pendingSince: null,
        pendingAction: null,
        rolloverOffered: false,
    };
}
