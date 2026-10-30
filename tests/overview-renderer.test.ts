import { loadImage } from "@napi-rs/canvas";
import { streetKickoffState } from "../src/rp/types";
import { matchDetailPage, matchMomentum, matchSummaryPage, overviewPage } from "../src/ui/matchMomentum";
import { renderOverview } from "../src/ui/overviewRenderer";
import { OVERVIEW_THEME as T } from "../src/ui/overviewTheme";
import { readableTeamColor } from "../src/ui/overviewDrawing";
import { overviewPayload } from "../src/rp/overviewUi";
const base = () => streetKickoffState("visual", "home", "away", [], [], 2);

it("keeps fixed export dimensions for empty and absent histories", async () => {
    const empty = base(),
        missing = base();
    delete missing.overview;
    for (const state of [empty, missing]) {
        const png = await matchMomentum(state);
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([T.summaryWidth, T.summaryHeight]);
    }
});
it("provides dedicated portrait views instead of shrinking the entire summary", async () => {
    const state = base();
    const stats = await matchDetailPage(state, "stats"),
        events = await matchDetailPage(state, "events");
    expect([stats.readUInt32BE(16), stats.readUInt32BE(20)]).toEqual([960, 1480]);
    expect([events.readUInt32BE(16), events.readUInt32BE(20)]).toEqual([960, 1040]);
    expect((await loadImage(stats)).width).toBe(960);
});
it("renders deterministically without changing names, counters, events or samples", async () => {
    const state = base();
    state.humanGoals = 123;
    state.npcGoals = 111;
    state.overviewContext = {
        guildId: "g",
        channelId: "c",
        homeName: "Associação Desportiva da Região Metropolitana dos Campeões",
        awayName: "Clube Atlético Internacional dos Trabalhadores",
    };
    const before = JSON.stringify(state);
    const first = await renderOverview(state, "summary", 0, true),
        second = await renderOverview(state, "summary", 0, true);
    expect(first.equals(second)).toBe(true);
    expect(JSON.stringify(state)).toBe(before);
});
it("does not reuse a stale image after match status or penalty score changes", async () => {
    const state = base(),
        open = await matchMomentum(state);
    state.phase = "ended";
    state.endedReason = "cancelled";
    const cancelled = await matchMomentum(state);
    expect(open.equals(cancelled)).toBe(false);
    state.endedReason = "fulltime";
    expect((await matchMomentum(state)).equals(cancelled)).toBe(false);
});
it("normalizes invalid and extreme pagination and preserves the last events", async () => {
    const state = base();
    state.overview!.events = Array.from({ length: 19 }, (_, i) => ({
        seq: i + 1,
        half: 1,
        turn: i + 1,
        side: "home",
        kind: "goal",
        actorId: `actor${i}`,
    }));
    expect(overviewPage(state, NaN)).toBe(0);
    expect(overviewPage(state, Infinity)).toBe(0);
    expect(overviewPage(state, -1)).toBe(0);
    expect(overviewPage(state, 999)).toBe(2);
    const first = await matchSummaryPage(state, NaN),
        last = await matchSummaryPage(state, 999);
    expect(first.equals(last)).toBe(false);
    const payload = await overviewPayload(state, "street", "visual", "events", NaN);
    expect(payload.embeds[0].data.description).toContain("1/3");
    const final = await overviewPayload(state, "street", "visual", "events", 2);
    expect(final.embeds[0].data.description).toContain("Jogador ctor18");
});
it("retains textual statistics, zero-attempt semantics and image descriptions in Discord", async () => {
    const payload = await overviewPayload(base(), "street", "visual", "stats");
    expect(payload.embeds[0].data.description).toContain("0/0 (Sem tentativas)");
    expect(payload.embeds[0].data.description).not.toContain("0/0 (0%)");
    expect(payload.files[0].description).toContain("Comparação de estatísticas");
    expect(payload.embeds[0].data.image?.url).toBe("attachment://estatisticas-partida.png");
});
it("does not format player-supplied markdown in event descriptions", async () => {
    const state = base();
    state.overview!.labels = { player: "**Apelido**" };
    state.overview!.events = [{ kind: "goal", actorId: "player", side: "home", half: 1, turn: 1, seq: 1 }];
    const payload = await overviewPayload(state, "street", "visual", "events");
    expect(payload.embeds[0].data.description).toContain("\\*\\*Apelido\\*\\*");
    expect(payload.allowedMentions.parse).toEqual([]);
});
function luminance(hex: string) {
    const channels = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return channels.reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
}
it("keeps the palette and adjusted team labels at AA text contrast", () => {
    for (const background of [T.background, T.surface]) {
        for (const foreground of [T.primary, T.secondary, T.muted, T.brand, readableTeamColor("#331111"), readableTeamColor("#143010")]) {
            expect((luminance(foreground) + 0.05) / (luminance(background) + 0.05)).toBeGreaterThanOrEqual(4.5);
        }
    }
});

it("adapts event page height without squeezing long actors and assists", async () => {
    const state = base();
    state.overview!.labels = {
        actor: "Alexandre Henrique de Albuquerque e Vasconcelos",
        assist: "João Guilherme de Albuquerque da Silva e Souza da Região Metropolitana",
    };
    state.overview!.events = Array.from({ length: 8 }, (_, i) => ({
        seq: i + 1,
        half: 1,
        turn: i + 1,
        kind: "goal",
        side: "home",
        actorId: "actor",
        assistId: "assist",
    }));
    const full = await matchDetailPage(state, "events");
    expect(full.readUInt32BE(20)).toBe(1860);
    state.overview!.events = state.overview!.events.slice(0, 3);
    const short = await matchDetailPage(state, "events");
    expect(short.readUInt32BE(20)).toBe(1040);
});
it("invalidates the cache when the actual match kind changes", async () => {
    const state = base();
    const { matchType: _kind, ...legacy } = state;
    const [street, older] = await Promise.all([matchMomentum(state), matchMomentum(legacy)]);
    expect(street.equals(older)).toBe(false);
});
it("keeps penalty scores separate and refreshes their cached image", async () => {
    const state = base();
    state.competition = {
        fixtureId: "p",
        guildId: "g",
        homeName: "Casa",
        awayName: "Fora",
        npcConst: { home: 0, away: 0 },
        sheets: {},
        decisive: true,
        extraTime: false,
        baseline: { home: 0, away: 0 },
        shootout: { orders: { home: [], away: [] }, ready: { home: true, away: true }, since: 0, pending: null, winner: null, kicks: [] },
    };
    const first = await matchMomentum(state);
    state.competition.shootout!.kicks.push({ side: "home", kicker: "p", scored: true, shot: 10, save: 3 });
    const next = await matchMomentum(state);
    expect(first.equals(next)).toBe(false);
    expect(state.humanGoals).toBe(0);
    const payload = await overviewPayload(state, "street", "p");
    expect(payload.embeds[0].data.description).toContain("Pênaltis: **1–0**");
});
