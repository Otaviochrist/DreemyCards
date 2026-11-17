import type {
    dreemycompetitions_editions,
    dreemycompetitions_fixtures,
    dreemycompetitions_outbox,
    dreemyrp_street_matches,
} from "@prisma/client";

export function fixture(uuid: string, status = "live"): dreemycompetitions_fixtures {
    return {
        uuid,
        status,
        editionId: "edicao",
        stage: 0,
        round: 1,
        group: 0,
        tieId: uuid,
        leg: 1,
        homeId: "casa",
        awayId: "fora",
        scheduledAt: null,
        lineup: {},
        readyDeadline: status === "lobby" ? new Date(0) : null,
        homeGoals: null,
        awayGoals: null,
        homePenalties: null,
        awayPenalties: null,
        winnerId: null,
        effectsApplied: false,
        revision: 0,
        staleNotifiedAt: null,
        settledAt: null,
        createdAt: new Date(0),
    };
}

export function match(uuid: string): dreemyrp_street_matches {
    return {
        uuid,
        challengerId: "casa",
        challengedId: "fora",
        homeCaptain: "casa",
        awayCaptain: "fora",
        homePlayers: ["casa"],
        awayPlayers: ["fora"],
        npcConst: 0,
        competitionFixtureId: uuid,
        state: {},
        status: "live",
        messageId: null,
        channelId: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
    };
}

export function edition(): dreemycompetitions_editions {
    return {
        uuid: "edicao",
        guildId: "servidor",
        name: "Beta",
        season: "2026",
        format: "league",
        status: "live",
        config: {},
        workflow: {},
        stage: 0,
        channelId: "canal",
        negotiationChannelId: null,
        messageId: null,
        createdBy: "staff",
        publishedAt: null,
        closedAt: null,
        prizesPaidAt: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
    };
}

export function notice(): dreemycompetitions_outbox {
    return {
        uuid: "aviso",
        sourceKey: "aviso",
        channelId: "canal",
        payload: {},
        status: "pending",
        attempts: 0,
        nextAttemptAt: new Date(0),
        claimedAt: null,
        sentAt: null,
        lastError: null,
        messageId: null,
        createdAt: new Date(0),
    };
}
