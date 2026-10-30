import { createHash } from "node:crypto";
import type { MatchState } from "../rp/types";
import { OVERVIEW_THEME as T } from "./overviewTheme";
import { renderOverview, type OverviewView } from "./overviewRenderer";
export { overviewNames, overviewTeamAssets, crestColor, distinguishColors } from "./overviewTeamAssets";
export const OVERVIEW_EVENTS_PER_PAGE = T.eventsPerPage;
const renderCache = new Map<string, Buffer>();
let cacheBytes = 0;
let renderTail: Promise<unknown> = Promise.resolve();
export function summaryPages(state: MatchState): number {
    return Math.max(1, Math.ceil((Array.isArray(state.overview?.events) ? state.overview.events.length : 0) / T.eventsPerPage));
}
export function overviewPage(state: MatchState, page = 0): number {
    return Math.max(0, Math.min(Number.isFinite(page) ? Math.trunc(page) : 0, summaryPages(state) - 1));
}
/** All views share a render slot and one bounded compressed-PNG cache. */
function render(state: MatchState, view: OverviewView, page: number, preview: boolean): Promise<Buffer> {
    page = overviewPage(state, page);
    const key = createHash("sha256")
        .update(
            JSON.stringify({
                version: 3,
                view,
                page,
                preview,
                score: [state.humanGoals, state.npcGoals],
                phase: state.phase,
                endedReason: state.endedReason,
                half: state.half,
                matchType: "matchType" in state ? state.matchType : undefined,
                competition: state.competition,
                context: state.overviewContext,
                clubFixture: "clubFixture" in state ? state.clubFixture : undefined,
                overview: { ...state.overview, publication: undefined, publicationClaim: undefined, messageId: undefined },
            }),
        )
        .digest("hex");
    const task = renderTail.then(async () => {
        const cached = renderCache.get(key);
        if (cached) return cached;
        const buffer = await renderOverview(state, view, page, preview);
        renderCache.set(key, buffer);
        cacheBytes += buffer.length;
        for (const [oldKey, old] of renderCache) {
            if (cacheBytes <= 16 * 1024 * 1024 && renderCache.size <= 16) break;
            renderCache.delete(oldKey);
            cacheBytes -= old.length;
        }
        return buffer;
    });
    renderTail = task.then(
        () => undefined,
        () => undefined,
    );
    return task;
}
export function matchMomentum(state: MatchState, preview = false): Promise<Buffer> {
    return render(state, "summary", 0, preview);
}
export function matchSummaryPage(state: MatchState, page = 0, preview = false): Promise<Buffer> {
    return render(state, "summary", page, preview);
}
export function matchDetailPage(state: MatchState, view: "events" | "stats", page = 0, preview = false): Promise<Buffer> {
    return render(state, view, page, preview);
}
