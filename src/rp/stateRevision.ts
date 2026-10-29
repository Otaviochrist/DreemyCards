import type { MatchEvent, MatchState } from "./types";

const overviewDeliveryKeys = [
    "labels",
    "goalNotificationsPending",
    "publication",
    "messageId",
    "publicationClaim",
    "publicationAttempts",
    "publicationNextAt",
    "publicationError",
    "publicationFailed",
    "publicationStartedAt",
] as const;
/** Publication bookkeeping is not a new football action. All game data remains part of the revision. */
export function gameFingerprint(state: MatchState): string {
    const clean = structuredClone(state);
    if (clean.overview) {
        for (const key of overviewDeliveryKeys) delete clean.overview[key];
        for (const event of clean.overview.events) delete event.goalNotification;
    }
    if ("botDelivery" in clean) delete clean.botDelivery;
    if ("rolloverOffered" in clean) delete clean.rolloverOffered;
    const canonical = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(canonical);
        if (value && typeof value === "object")
            return Object.fromEntries(
                Object.entries(value)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([key, item]) => [key, canonical(item)]),
            );
        return value;
    };
    return JSON.stringify(canonical(clean));
}
function eventKey(event: MatchEvent): string {
    return JSON.stringify([event.seq, event.half, event.turn, event.side, event.kind, event.actorId]);
}
/** Merge delivery updates only after comparing the original game revision. */
export function preservePublication(state: MatchState, current: MatchState): MatchState {
    const next = structuredClone(state);
    if (!next.overview || !current.overview) return next;
    for (const key of overviewDeliveryKeys) {
        if (key === "goalNotificationsPending") continue;
        if (Object.hasOwn(current.overview, key)) Object.assign(next.overview, { [key]: current.overview[key] });
        else delete next.overview[key];
    }
    const existing = new Map(current.overview.events.map((event) => [eventKey(event), event]));
    for (const event of next.overview.events) {
        const saved = existing.get(eventKey(event));
        if (saved?.goalNotification) event.goalNotification = structuredClone(saved.goalNotification);
    }
    next.overview.goalNotificationsPending = next.overview.events.some((event) => event.goalNotification?.status === "pending");
    return next;
}
